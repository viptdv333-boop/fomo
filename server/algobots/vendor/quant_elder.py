"""Explicit intraday Triple Screen adaptation. Pure calculations, no broker I/O."""
from decimal import Decimal, ROUND_CEILING, ROUND_FLOOR
import math

FAMILY = 'elder_three_screens'
NAME = 'Элдер · три экрана 4H/1H/15m'
HISTORY = 200
MIN_SLOW = 35  # MACD 26 + signal 9; short-lived contracts need not have 200 bars.
MIN_HOURLY = 15  # Fourteen true ranges for ATR14.


def ema(values, period):
    result = []
    alpha = 2 / (period + 1)
    for value in values:
        result.append(value if not result else alpha * value + (1-alpha) * result[-1])
    return result


def histograms(bars):
    closes = [b['c'] for b in bars]
    macd = [a-b for a, b in zip(ema(closes, 12), ema(closes, 26))]
    return [a-b for a, b in zip(macd, ema(macd, 9))]


def boundary(value, tick, side):
    step = Decimal(str(tick))
    units = (Decimal(str(value))/step).to_integral_value(
        rounding=ROUND_CEILING if side == 1 else ROUND_FLOOR)
    return float((units+side)*step)


def screens(four_hour, hourly, quarter_hour, now):
    from .quant_strategies import closed_bars
    from .entry_indicators import _rma
    entry = closed_bars(quarter_hour, 900, now)
    if not entry or not 0 <= now-entry[-1]['end'] < 900:
        return None
    asof = entry[-1]['end']
    slow = closed_bars(four_hour, 14400, asof)
    middle = closed_bars(hourly, 3600, asof)
    # Overnight/session gaps do not invalidate the most recent closed higher-TF
    # screen. The working 15m must be fresh; unavailable source reads fail outside.
    if len(slow) < MIN_SLOW or len(middle) < MIN_HOURLY:
        return None
    # Bounded warm-up windows: the same snapshot survives cache/restart changes.
    slow, middle = slow[-HISTORY:], middle[-HISTORY:]
    histogram = histograms(slow)
    force = ema([(b['c']-p['c'])*b['v'] for p, b in zip(middle, middle[1:])], 2)
    tr = [None] + [max(b['h']-b['l'], abs(b['h']-p['c']), abs(b['l']-p['c']))
                   for p, b in zip(middle, middle[1:])]
    atr = _rma(tr, 14)[-1]
    if not atr or not math.isfinite(atr) or atr <= 0:
        return None
    anchors = {}
    for side in (1, -1):
        start = len(middle)-1
        while start > 1 and side*force[start-2] < 0:
            start -= 1
        pullback = middle[min(start, len(middle)-2):]
        anchors[str(side)] = (min(b['l'] for b in pullback) if side == 1
                              else max(b['h'] for b in pullback))
    return dict(macd_hist=histogram[-1], previous_macd_hist=histogram[-2],
                macd_slope=histogram[-1]-histogram[-2], force2=force[-1], atr1h=atr,
                anchor=anchors, high=entry[-1]['h'], low=entry[-1]['l'],
                slow_bars=len(slow), hourly_bars=len(middle),
                four_hour_end=slow[-1]['end'], hourly_end=middle[-1]['end'],
                entry_bar_end=asof, valid_until=asof+900)


def conditions(evidence, side):
    e = evidence or {}
    return (
        ('Экран 1: наклон MACD(12,26,9) 4H', e.get('macd_slope'), '>' if side == 1 else '<', 0),
        ('Экран 2: Force Index EMA(2) 1H — откат', e.get('force2'), '<' if side == 1 else '>', 0),
        ('Экран 3: свежая цена за экстремумом закрытой 15m + один тик',
         e.get('price'), '>=' if side == 1 else '<=', (e.get('trigger') or {}).get(str(side))),
    )


def permits(evidence, side, price, now):
    e = evidence or {}
    trigger = (e.get('trigger') or {}).get(str(side))
    return bool(trigger is not None and math.isfinite(price) and price > 0 and
                e['entry_bar_end'] <= now < e['valid_until'] and
                0 <= now-e['quote_at'] <= 30 and
                side*e['macd_slope'] > 0 and side*e['force2'] < 0 and
                side*(price-trigger) >= 0)


def attach(packet, four_hour, hourly, quarter_hour, quote, tick, now):
    """Attach only this family's evidence; existing decisions remain untouched."""
    from .quant_strategies import timestamp
    evidence = screens(four_hour, hourly, quarter_hour, now)
    if evidence and quote and tick and math.isfinite(float(tick)) and float(tick) > 0:
        evidence.update(price=float(quote['price']), quote_at=timestamp(quote['time']),
                        trigger={'1': boundary(evidence['high'], tick, 1),
                                 '-1': boundary(evidence['low'], tick, -1)})
        if not (math.isfinite(evidence['price']) and evidence['price'] > 0 and
                0 <= now-evidence['quote_at'] <= 30):
            evidence.pop('price')
    packet['elder'] = evidence
    for side in (1, -1):
        packet['decisions'][(FAMILY, side)] = dict(
            enter=permits(evidence, side, (evidence or {}).get('price', 0), now), exit=False)
    return packet


def stop_price(evidence, tick, side):
    e = evidence or {}
    anchor, atr = (e.get('anchor') or {}).get(str(side)), e.get('atr1h')
    if (side not in (-1, 1) or anchor is None or atr is None or
            not all(math.isfinite(float(v)) and float(v) > 0 for v in (anchor, atr, tick))):
        raise ValueError('Нет структурной опоры и часового ATR для трёх экранов')
    step = Decimal(str(tick))
    raw = Decimal(str(anchor))-side*Decimal(str(atr))
    result = float((raw/step).to_integral_value(
        rounding=ROUND_FLOOR if side == 1 else ROUND_CEILING)*step)
    if result <= 0:
        raise ValueError('Некорректный структурный стоп трёх экранов')
    return result


def exit_signal(four_hour, opened_at, now, side):
    from .quant_strategies import closed_bars
    bars = closed_bars(four_hour, 14400, now)
    # Check each missed close with the same available <=200-bar prefix as entry.
    for i in range(MIN_SLOW-1, len(bars)):
        if bars[i]['end'] <= opened_at:
            continue
        hist = histograms(bars[max(0, i-HISTORY+1):i+1])
        if side*(hist[-1]-hist[-2]) < 0:
            return True
    return False
