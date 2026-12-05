"""Closed-bar strategies shared by replay, entry worker and risk worker.

Public-rule intraday adaptations; their implementation is not a profitability
claim. No broker, account state, future candle or order side effects here.
"""
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_CEILING, ROUND_FLOOR
import math
from statistics import mean, pstdev
from .entry_indicators import _rma
from . import quant_entry_filters as entry_filters
from . import quant_momentum as momentum
from . import quant_elder as elder

MSK = timezone(timedelta(hours=3))
VERSION = 1
_BASE_NAMES = {
    'noise_area': 'Noise Area + VWAP',
    'connors_rsi2': 'RSI(2) · откат по тренду',
    'bb20_reentry': 'Bollinger · возврат в диапазон',
    'double_seven': 'Double Seven',
    'ibs_one_bar': 'IBS · возврат после крайнего закрытия',
}
STRATEGIES = {
    **_BASE_NAMES,
    'opening_range_breakout': 'ORB · пробой диапазона открытия',
    'intraday_momentum': 'Внутридневной импульс',
    'time_series_momentum': 'Time-series momentum · свинг',
    elder.FAMILY: elder.NAME,
}
PRIORITY = tuple(STRATEGIES)
BASE_STRATEGIES = tuple(_BASE_NAMES)


def for_horizon(horizon):
    return BASE_STRATEGIES + ((*momentum.SESSION_FAMILIES, elder.FAMILY) if horizon == 'intraday'
                              else (momentum.SWING_FAMILY,))


def timestamp(value):
    if isinstance(value, (int, float)):
        return float(value)
    stamp = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
    if stamp.tzinfo is None:
        raise ValueError('Свеча без часового пояса')
    return stamp.timestamp()


def closed_bars(rows, seconds, now):
    if not isinstance(seconds, int) or not 60 <= seconds <= 86400:
        raise ValueError('Индикаторы поддерживают временные свечи от 1м до 1Д')
    result = []
    previous = None
    for row in rows:
        at = timestamp(row['t'])
        end = timestamp(row.get('close_time', at + seconds))
        if row.get('isComplete') is not True or end > now:
            continue
        values = [float(row[k]) for k in ('o', 'h', 'l', 'c', 'v')]
        o, h, l, c, v = values
        if (not all(math.isfinite(x) for x in [at, end, *values]) or
                not 0 < l <= min(o, c) <= max(o, c) <= h or v < 0 or
                not at < end <= at + seconds or previous is not None and at <= previous):
            raise ValueError('Неполные или неупорядоченные свечи')
        result.append(dict(t=at, end=end, o=o, h=h, l=l, c=c, v=v))
        previous = at
    return result


def evaluate(rows, seconds, now, *, entry_checks=True, session_windows=(), exit_level=None, _prepared=None):
    """Return last CLOSED bar's entry/exit decisions, never infer live-bar closure."""
    bars = closed_bars(rows, seconds, now) if _prepared is None else _prepared["bars"]
    if len(bars) < 201:
        return None
    c = [b['c'] for b in bars] if _prepared is None else _prepared['closes']
    if _prepared is None:
        gains = [None] + [max(b-a, 0) for a, b in zip(c, c[1:])]
        losses = [None] + [max(a-b, 0) for a, b in zip(c, c[1:])]
        gain, loss = _rma(gains, 2)[-1], _rma(losses, 2)[-1]
    else:
        gain, loss = _prepared['gain'], _prepared['loss']
    rsi = 0 if gain == loss == 0 else 100 if loss == 0 else 100-100/(1+gain/loss)
    if _prepared is None:
        tr = [None] + [max(b['h']-b['l'], abs(b['h']-p['c']), abs(b['l']-p['c']))
                       for p, b in zip(bars, bars[1:])]
        atr_series = _rma(tr, 14)
        atr = atr_series[-1]
    else:
        atr = _prepared['atr']
        atr_series = [_prepared['previous_atr'], atr]
    if not atr or not math.isfinite(atr):
        return None
    last = bars[-1]
    ma5, ma200 = mean(c[-5:]), mean(c[-200:])
    mid, sd = mean(c[-20:]), pstdev(c[-20:])
    prior_mid, prior_sd = mean(c[-21:-1]), pstdev(c[-21:-1])
    ibs = (last['c']-last['l'])/(last['h']-last['l']) if last['h'] > last['l'] else .5
    sessions = _prepared['sessions'] if _prepared is not None else defaultdict(list)
    if _prepared is None:
        for b in bars:
            sessions[datetime.fromtimestamp(b['t'], MSK).date()].append(b)
    days = sorted(sessions)
    today = sessions[days[-1]]
    slot = datetime.fromtimestamp(last['t'], MSK).time()
    moves = []
    for day in days[-15:-1]:
        own = sessions[day]
        same = (next((b for b in own if datetime.fromtimestamp(b['t'], MSK).time() == slot), None) if _prepared is None else _prepared['slots'][day].get(slot))
        if same:
            moves.append(abs(same['c']/own[0]['o']-1))
    noise = None
    volume = sum(b['v'] for b in today)
    if len(moves) == 14 and volume > 0:
        sigma = mean(moves)
        opening, prev = today[0]['o'], sessions[days[-2]][-1]['c']
        vwap = sum((b['h']+b['l']+b['c'])/3*b['v'] for b in today)/volume
        noise = max(opening, prev)*(1+sigma), min(opening, prev)*(1-sigma), vwap
    extra = {}
    if seconds == 900 and session_windows:
        extra = momentum.session_facts(today, sessions, days, session_windows, MSK)
    if seconds == 3600:
        lookback = momentum.SWING_BARS
        extra = dict(swing_atr=(c[-1]-c[-1-lookback])/atr,
                     previous_swing_atr=(c[-2]-c[-2-lookback])/atr_series[-2]
                     if atr_series[-2] else None)
    decisions = {}
    for side in (1, -1):
        trend = side*(c[-1]-ma200) > 0
        directional_rsi = rsi if side == 1 else 100-rsi
        position = ibs if side == 1 else 1-ibs
        band, old_band = mid-side*2*sd, prior_mid-side*2*prior_sd
        edge = (max(noise[0], noise[2]) if side == 1 else min(noise[1], noise[2])) if noise else None
        entries = {
            'noise_area': edge is not None and side*(c[-1]-edge) > 0,
            'connors_rsi2': trend and directional_rsi < 5,
            'bb20_reentry': side*(c[-2]-old_band) <= 0 < side*(c[-1]-band),
            'double_seven': trend and side*c[-1] == min(side*x for x in c[-7:]),
            'ibs_one_bar': position < .2,
        }
        exits = {'noise_area': edge is not None and side*(c[-1]-edge) < 0,
                 'connors_rsi2': side*(c[-1]-ma5) > 0,
                 'bb20_reentry': side*(c[-1]-mid) > 0,
                 'double_seven': side*c[-1] == max(side*x for x in c[-7:]),
                 'ibs_one_bar': True}
        for name in BASE_STRATEGIES:
            decisions[(name, side)] = dict(enter=bool(entries[name]), exit=bool(exits[name]))
        for name in momentum.SESSION_FAMILIES + (momentum.SWING_FAMILY,):
            enter = momentum.confirms(momentum.entry_conditions(name, side, extra, c[-1]))
            if name == 'opening_range_breakout':
                level = exit_level if exit_level is not None else extra.get('orb_high' if side == 1 else 'orb_low')
                leave = seconds == 900 and momentum.orb_lost(side, c[-1], level)
            else:
                leave = name == momentum.SWING_FAMILY and 'swing_atr' in extra and side*extra['swing_atr'] <= 0
            decisions[(name, side)] = dict(enter=enter, exit=leave)
    packet = dict(version=VERSION, at=last['end'], close=c[-1], atr=atr,
                rsi2=rsi, ibs=ibs, noise_ready=noise is not None, decisions=decisions,
                facts=dict(previous_close=c[-2], sma200=ma200, sma5=ma5,
                           bb_mid=mid, bb_lower=mid-2*sd, bb_upper=mid+2*sd,
                           previous_bb_lower=prior_mid-2*prior_sd, previous_bb_upper=prior_mid+2*prior_sd,
                           min7=min(c[-7:]), max7=max(c[-7:]),
                           noise_upper=noise[0] if noise else None,
                           noise_lower=noise[1] if noise else None,
                           vwap=noise[2] if noise else None, **extra))
    if entry_checks:
        packet.update(entry_filter_version=entry_filters.VERSION,
                      entry_features=entry_filters.features(bars, atr, _widths=None if _prepared is None else _prepared['widths']))
    for side in (1, -1):
        packet['decisions'][(elder.FAMILY, side)] = dict(enter=False, exit=False)
    return packet


def entry_stop(family, packet, tick, side):
    if family == elder.FAMILY:
        return elder.stop_price(packet.get('elder'), tick, side)
    return stop_price(packet['close'], packet['atr'], tick, side)


def stop_price(entry, atr, tick, side):
    if side not in (-1, 1) or not all(math.isfinite(x) and x > 0 for x in (entry, atr, tick)):
        raise ValueError('Недостоверные параметры стопа')
    step = Decimal(str(tick))
    raw = Decimal(str(entry))-side*2*Decimal(str(atr))
    stop = (raw/step).to_integral_value(rounding=ROUND_FLOOR if side == 1 else ROUND_CEILING)*step
    if stop <= 0 or side*(entry-float(stop)) <= 0:
        raise ValueError('Стоп по неверную сторону входа')
    return float(stop)
