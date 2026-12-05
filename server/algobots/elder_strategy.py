"""Configurable FOMO Triple Screen adapter; vendor reference remains unchanged."""
from decimal import Decimal, ROUND_CEILING, ROUND_FLOOR
import math
from vendor import quant_elder as reference
from vendor.quant_strategies import timestamp
from vendor.entry_indicators import _rma

FAMILY = reference.FAMILY
TIMEFRAMES = {'1': 60, '5': 300, '15': 900, '60': 3600, '240': 14400, 'D': 86400, 'W': 604800}
DEFAULTS = dict(trendTf='240', pullbackTf='60', entryTf='15', macdFast=12, macdSlow=26,
                macdSignal=9, forcePeriod=2, entryTicks=1, stopMode='structure_atr',
                atrPeriod=14, atrMultiplier=1, stopTicks=0, stopLookback=0)


def settings(value=None):
    c = dict(DEFAULTS, **(value or {}))
    if set(c) != set(DEFAULTS):
        raise ValueError('Неизвестная настройка Элдера')
    for key in ('trendTf', 'pullbackTf', 'entryTf'):
        if c[key] not in TIMEFRAMES or key == 'entryTf' and c[key] == 'W':
            raise ValueError('Неподдерживаемый таймфрейм Элдера')
    if not TIMEFRAMES[c['trendTf']] > TIMEFRAMES[c['pullbackTf']] > TIMEFRAMES[c['entryTf']]:
        raise ValueError('Таймфреймы: тренд > откат > вход')
    for key, lo, hi in [('macdFast', 1, 100), ('macdSlow', 2, 200), ('macdSignal', 1, 100),
                        ('forcePeriod', 1, 100), ('entryTicks', 0, 100), ('atrPeriod', 1, 100),
                        ('stopTicks', 0, 100), ('stopLookback', 0, 200)]:
        if type(c[key]) is not int or not lo <= c[key] <= hi:
            raise ValueError('Некорректный параметр: ' + key)
    if c['macdFast'] >= c['macdSlow'] or c['stopMode'] not in ('structure_atr', 'structure', 'atr'):
        raise ValueError('Некорректные периоды MACD или способ стопа')
    if not isinstance(c['atrMultiplier'], (int, float)) or not math.isfinite(c['atrMultiplier']) or not 0 <= c['atrMultiplier'] <= 10:
        raise ValueError('Некорректный множитель ATR')
    if c['stopMode'] != 'structure' and c['atrMultiplier'] <= 0:
        raise ValueError('Множитель ATR должен быть больше нуля')
    return c


def label(tf):
    return {'1': '1м', '5': '5м', '15': '15м', '60': '1ч', '240': '4ч', 'D': '1Д', 'W': '1Н'}[tf]


def history(c):
    return max(200, c['macdSlow'] * 3, c['forcePeriod'] * 3, c['atrPeriod'] * 3, c['stopLookback'])


def minimums(c):
    return c['macdSlow'] + c['macdSignal'], max(c['forcePeriod'] + 1, c['atrPeriod'] + 1 if c['stopMode'] != 'structure' else 2)


def closed_bars(rows, seconds, now):
    # Same OHLCV/causality checks as the reference, extended for weekly screens.
    result, previous = [], None
    for row in rows:
        at = timestamp(row['t'])
        end = timestamp(row.get('close_time', at + seconds))
        if row.get('isComplete') is not True or end > now:
            continue
        o, h, l, close, v = [float(row[k]) for k in ('o', 'h', 'l', 'c', 'v')]
        if (not all(math.isfinite(x) for x in (at, end, o, h, l, close, v)) or
                not 0 < l <= min(o, close) <= max(o, close) <= h or v < 0 or
                not at < end <= at + seconds or previous is not None and at <= previous):
            raise ValueError('Неполные или неупорядоченные свечи Элдера')
        result.append(dict(t=at, end=end, o=o, h=h, l=l, c=close, v=v))
        previous = at
    return result


def histograms(bars, c):
    closes = [b['c'] for b in bars]
    macd = [a-b for a, b in zip(reference.ema(closes, c['macdFast']), reference.ema(closes, c['macdSlow']))]
    return [a-b for a, b in zip(macd, reference.ema(macd, c['macdSignal']))]


def boundary(value, tick, side, c=None):
    c = c or DEFAULTS
    step = Decimal(str(tick))
    units = (Decimal(str(value))/step).to_integral_value(rounding=ROUND_CEILING if side == 1 else ROUND_FLOOR)
    return float((units + side * c['entryTicks']) * step)


def screens(four_hour, hourly, entry_bars, now, c=None):
    c = c or DEFAULTS
    entry_seconds = TIMEFRAMES[c['entryTf']]
    entry = closed_bars(entry_bars, entry_seconds, now)
    if not entry or not 0 <= now-entry[-1]['end'] < entry_seconds:
        return None
    asof = entry[-1]['end']
    slow = closed_bars(four_hour, TIMEFRAMES[c['trendTf']], asof)
    middle = closed_bars(hourly, TIMEFRAMES[c['pullbackTf']], asof)
    min_slow, min_middle = minimums(c)
    if len(slow) < min_slow or len(middle) < min_middle:
        return None
    slow, middle = slow[-history(c):], middle[-history(c):]
    histogram = histograms(slow, c)
    force = reference.ema([(b['c']-p['c'])*b['v'] for p, b in zip(middle, middle[1:])], c['forcePeriod'])
    tr = [None] + [max(b['h']-b['l'], abs(b['h']-p['c']), abs(b['l']-p['c'])) for p, b in zip(middle, middle[1:])]
    atr = _rma(tr, c['atrPeriod'])[-1]
    if c['stopMode'] != 'structure' and (not atr or not math.isfinite(atr) or atr <= 0):
        return None
    anchors = {}
    for side in (1, -1):
        start = len(middle)-1
        while start > 1 and side*force[start-2] < 0:
            start -= 1
        pullback = middle[-c['stopLookback']:] if c['stopLookback'] else middle[min(start, len(middle)-2):]
        anchors[str(side)] = min(b['l'] for b in pullback) if side == 1 else max(b['h'] for b in pullback)
    return dict(macd_hist=histogram[-1], previous_macd_hist=histogram[-2], macd_slope=histogram[-1]-histogram[-2],
                force2=force[-1], atr1h=atr or 0, anchor=anchors, high=entry[-1]['h'], low=entry[-1]['l'],
                slow_bars=len(slow), hourly_bars=len(middle), four_hour_end=slow[-1]['end'],
                hourly_end=middle[-1]['end'], entry_bar_end=asof, valid_until=asof+entry_seconds)


permits = reference.permits


def stop_price(evidence, tick, side, c=None, entry=None):
    c = c or DEFAULTS
    e = evidence or {}
    anchor, atr = (e.get('anchor') or {}).get(str(side)), e.get('atr1h')
    base = entry if c['stopMode'] == 'atr' else anchor
    if side not in (-1, 1) or base is None or not math.isfinite(base) or base <= 0 or tick <= 0:
        raise ValueError('Нет опоры для стопа Элдера')
    distance = Decimal(0)
    if c['stopMode'] != 'structure':
        if atr is None or not math.isfinite(atr) or atr <= 0:
            raise ValueError('Нет ATR для стопа Элдера')
        distance = Decimal(str(atr)) * Decimal(str(c['atrMultiplier']))
    step = Decimal(str(tick))
    raw = Decimal(str(base)) - side * (distance + step * c['stopTicks'])
    result = float((raw/step).to_integral_value(rounding=ROUND_FLOOR if side == 1 else ROUND_CEILING)*step)
    if result <= 0:
        raise ValueError('Некорректный стоп Элдера')
    return result


def exit_signal(four_hour, opened_at, now, side, c=None):
    c = c or DEFAULTS
    bars = closed_bars(four_hour, TIMEFRAMES[c['trendTf']], now)
    for i in range(minimums(c)[0]-1, len(bars)):
        if bars[i]['end'] <= opened_at:
            continue
        hist = histograms(bars[max(0, i-history(c)+1):i+1], c)
        if side*(hist[-1]-hist[-2]) < 0:
            return True
    return False
