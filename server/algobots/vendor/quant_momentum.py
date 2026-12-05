"""Candle-based additions to the strategies robot."""
from datetime import datetime
from operator import eq, ge, gt, le, lt
from statistics import mean

BAR = 900
OPENING_BARS = 2
RVOL_DAYS = 10
RVOL_MIN = 1.5
SWING_BARS = 48
SWING_ATR = 1.0
SESSION_FAMILIES = ('opening_range_breakout', 'intraday_momentum')
SWING_FAMILY = 'time_series_momentum'


def session_windows(row, day, timestamp, msk):
    """Trading windows from the broker calendar, bounded by the MOEX evening split."""
    if row.get('isTradingDay') is not True:
        return ()

    def read(key):
        value = row.get(key)
        if not value:
            return None
        try:
            at = timestamp(value)
            return at if datetime.fromtimestamp(at, msk).date() == day else None
        except (ValueError, TypeError, OverflowError, OSError):
            return None

    start, end = read('startTime'), read('endTime')
    if start is None or end is None or start >= end:
        return ()
    evening_end = read('eveningEndTime') or end
    evening_end = max(end, evening_end)
    evening_start = read('eveningStartTime') or read('eveningOpeningAuctionEndTime')
    if evening_start is None:
        evening_start = datetime(day.year, day.month, day.day, 19, tzinfo=msk).timestamp()
    if start < evening_start < evening_end:
        return ((start, min(end, evening_start)), (evening_start, evening_end))
    return ((start, end),)


def session_facts(today, sessions, days, windows, msk):
    last = today[-1]
    window = next(((start, end) for start, end in windows
                   if start <= last['t'] < last['end'] <= end), None)
    if window is None:
        return {}
    start, end = window
    # Align to whole 15-minute bars. A partial opening bar may contain an auction.
    first = int(start//BAR)*BAR
    if first < start:
        first += BAR
    bars = {bar['t']: bar for bar in today if bar['end']-bar['t'] == BAR}
    opening = [bars.get(first+i*BAR) for i in range(OPENING_BARS)]
    trigger = (int(end)-30*60)//BAR*BAR
    cap = datetime.fromtimestamp(last['t'], msk).replace(hour=23, minute=35, second=0, microsecond=0)
    exit_at = min(end-300, cap.timestamp())
    previous = bars.get(last['t']-BAR)
    facts = dict(session_exit_at=exit_at, session_minutes_left=(exit_at-last['end'])/60,
                 momentum_minutes_to_signal=(trigger-last['end'])/60)
    if opening[0] is not None:
        facts['session_move'] = last['c']-opening[0]['o']
    if not all(opening) or last['t'] < first+OPENING_BARS*BAR or not previous:
        return facts
    clock = datetime.fromtimestamp(last['t'], msk).time()
    volumes = []
    for day in reversed(days[-21:-1]):
        match = next((b for b in sessions[day] if b['end']-b['t'] == BAR
                      and datetime.fromtimestamp(b['t'], msk).time() == clock), None)
        if match is not None:
            volumes.append(match['v'])
            if len(volumes) == RVOL_DAYS:
                break
    baseline = mean(volumes) if len(volumes) == RVOL_DAYS else 0
    facts.update(orb_high=max(b['h'] for b in opening), orb_low=min(b['l'] for b in opening),
                 orb_previous_close=previous['c'], orb_rvol=last['v']/baseline if baseline > 0 else None)
    return facts


def entry_conditions(family, side, facts, price):
    """Each condition is shared by the entry decision and its user card."""
    if family == 'opening_range_breakout':
        edge = facts.get('orb_high' if side == 1 else 'orb_low')
        previous = facts.get('orb_previous_close')
        return (
            ('Предыдущее закрытие относительно границы открытия', previous,
             '<=' if side == 1 else '>=', edge),
            ('Текущее закрытие за границей открытия', price, '>' if side == 1 else '<', edge),
            ('Объём к среднему в то же время за 10 торговых дней', facts.get('orb_rvol'), '>=', RVOL_MIN),
            ('Минут до обязательного выхода', facts.get('session_minutes_left'), '>', 5),
        )
    if family == 'intraday_momentum':
        move = facts.get('session_move')
        return (
            ('Минут до сигнальной свечи', facts.get('momentum_minutes_to_signal'), '=', 0),
            ('Движение с открытия сессии в сторону сделки', side*move if move is not None else None, '>', 0),
            ('Минут до обязательного выхода', facts.get('session_minutes_left'), '>', 5),
        )
    move, previous = facts.get('swing_atr'), facts.get('previous_swing_atr')
    return (
        ('Движение за 48 часовых свечей по направлению / ATR14', side*move if move is not None else None,
         '>=', SWING_ATR),
        ('То же значение на предыдущей свече', side*previous if previous is not None else None,
         '<', SWING_ATR),
    )


def confirms(conditions):
    compare = {'>': gt, '>=': ge, '<': lt, '<=': le, '=': eq}
    return all(value is not None and reference is not None and compare[op](value, reference)
               for _, value, op, reference in conditions)


def orb_lost(side, close, edge):
    return edge is not None and side*(close-edge) <= 0
