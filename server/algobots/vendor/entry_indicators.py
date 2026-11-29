"""Индикаторы и оценки качества для сценариев горизонтального входа.

Расчёт использует только доступный префикс закрытых свечей и не обращается
к брокеру. Отсутствующие наблюдения остаются неизвестными, а не заменяются
нулевыми значениями.
"""
from bisect import bisect_right
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from fractions import Fraction
from statistics import median
from functools import lru_cache
from operator import mul
import math

MSK = timezone(timedelta(hours=3))
QUALITY_VERSION = 'entry-quality-v2'


def _sma(values, length):
    out = [None] * len(values)
    start = next((i for i, x in enumerate(values) if x is not None), len(values))
    if start + length > len(values):
        return out
    total = sum(values[start:start + length])
    out[start + length - 1] = total / length
    for i in range(start + length, len(values)):
        total += values[i] - values[i - length]
        out[i] = total / length
    return out


def _rma(values, length):
    out = [None] * len(values)
    start = next((i for i, x in enumerate(values) if x is not None), len(values))
    if start + length > len(values):
        return out
    previous = sum(values[start:start + length]) / length
    out[start + length - 1] = previous
    k = 1 / length
    for i in range(start + length, len(values)):
        previous = values[i] * k + previous * (1 - k)
        out[i] = previous
    return out


@lru_cache(maxsize=16)
def _alma_weights(length):
    center = 0.85 * (length - 1)
    width = length / 6
    return tuple(math.exp(-0.5 * ((i - center) / width) ** 2) for i in range(length))


def _alma(values, length):
    """ALMA of closes, with the same window, offset and sigma as the chart."""
    weights = _alma_weights(length)
    total = sum(weights)
    out = [None] * len(values)
    for end in range(length, len(values) + 1):
        out[end - 1] = sum(map(mul, values[end-length:end], weights)) / total
    return out


def _ema(values, length):
    """Chart EMA: first complete SMA seed, not the first close."""
    out = [None] * len(values)
    start = next((i for i, x in enumerate(values) if x is not None), len(values))
    if start + length > len(values):
        return out
    previous = sum(values[start:start+length]) / length
    out[start+length-1] = previous
    k = 2 / (length+1)
    for i in range(start+length, len(values)):
        previous = values[i]*k + previous*(1-k)
        out[i] = previous
    return out


def _rsi14(closes):
    gain, loss = [None]*len(closes), [None]*len(closes)
    for i in range(1, len(closes)):
        change = closes[i]-closes[i-1]
        gain[i], loss[i] = max(change, 0), max(-change, 0)
    gain, loss = _rma(gain, 14), _rma(loss, 14)
    return [None if a is None or b is None else
            100.0 if b == 0 else 0.0 if a == 0 else 100-100/(1+a/b)
            for a, b in zip(gain, loss)]


def _sar_direction(high, low, closes):
    """Same closed-prefix SAR(.02,.02,.2) as chart; hide noncausal bar zero.

 The chart seeds its first point using close[1]; that point is NEVER exposed
 as a value known at bar zero. Index 1 and later use only known candles.
 """
    direction = [0]*len(closes)
    if len(closes) < 2:
        return direction
    up = closes[1] >= closes[0]
    current = low[0] if up else high[0]
    extreme = high[0] if up else low[0]
    acceleration = .02
    for i in range(1, len(closes)):
        value = current+acceleration*(extreme-current)
        if up:
            value = min(value, low[i-1], low[i-2] if i > 1 else low[i-1])
            if low[i] < value:
                up, value, extreme, acceleration = False, extreme, low[i], .02
            elif high[i] > extreme:
                extreme, acceleration = high[i], min(acceleration+.02, .2)
        else:
            value = max(value, high[i-1], high[i-2] if i > 1 else high[i-1])
            if high[i] > value:
                up, value, extreme, acceleration = True, extreme, high[i], .02
            elif low[i] < extreme:
                extreme, acceleration = low[i], min(acceleration+.02, .2)
        current = value
        direction[i] = 1 if up else -1
    return direction


def series(bars):
    """One chronological pass; every array position uses only its prefix."""
    n = len(bars)
    highs, lows, closes, volumes = (
        [Decimal(str(bar[key])) for bar in bars] for key in ('h', 'l', 'c', 'v'))
    h, l, c, v = (list(map(float, values)) for values in (highs, lows, closes, volumes))
    price_sums = [high + low + close for high, low, close in zip(highs, lows, closes)]
    plus, minus, tr = ([None] * n for _ in range(3))
    ad = []
    cumulative = 0.0
    for i in range(n):
        cumulative += (((c[i] - l[i]) - (h[i] - c[i])) / (h[i] - l[i]) * v[i]
                       if h[i] != l[i] else 0.0)
        ad.append(cumulative)
        if i:
            up, down = highs[i] - highs[i-1], lows[i-1] - lows[i]
            plus[i] = float(up) if up > down and up > 0 else 0.0
            minus[i] = float(down) if down > up and down > 0 else 0.0
            tr[i] = max(h[i] - l[i], abs(h[i] - c[i-1]), abs(l[i] - c[i-1]))
    sp, sm, st = (_rma(x, 14) for x in (plus, minus, tr))
    pdi, mdi, dx = ([None] * n for _ in range(3))
    for i in range(n):
        if st[i] is not None:
            pdi[i] = 100 * sp[i] / st[i] if st[i] else 0.0
            mdi[i] = 100 * sm[i] / st[i] if st[i] else 0.0
            total = pdi[i] + mdi[i]
            dx[i] = 100 * abs(pdi[i] - mdi[i]) / total if total else 0.0
    raw = [None] * n
    for i in range(13, n):
        hi, lo = max(h[i-13:i+1]), min(l[i-13:i+1])
        raw[i] = 100 * (c[i] - lo) / (hi - lo) if hi != lo else 50.0
    k = _sma(raw, 3)
    mfi = [None] * n
    zero = Decimal(0)
    positive, negative = [zero] * n, [zero] * n
    incoming = outgoing = zero
    for i in range(1, n):
        # The common divisor of the typical prices cancels out in MFI.
        if price_sums[i] > price_sums[i-1]:
            positive[i] = price_sums[i] * volumes[i]
        elif price_sums[i] < price_sums[i-1]:
            negative[i] = price_sums[i] * volumes[i]
        incoming += positive[i]
        outgoing += negative[i]
        if i > 14:
            incoming -= positive[i-14]
            outgoing -= negative[i-14]
        total = incoming + outgoing
        if i >= 14 and total > 0:
            mfi[i] = float(100 * incoming / total)
    vwap, vwap_distance = [], []
    day, volume_day, price_volume_day = None, zero, zero
    for i, bar in enumerate(bars):
        at = datetime.fromisoformat(str(bar['t']).replace('Z', '+00:00'))
        if at.tzinfo is None:
            raise ValueError('timezone required')
        key = at.astimezone(MSK).date()
        if key != day:
            day, volume_day, price_volume_day = key, zero, zero
        volume_day += volumes[i]
        price_volume_day += price_sums[i] * volumes[i]
        divisor = 3 * volume_day
        vwap.append(float(price_volume_day / divisor) if divisor else None)
        # Compare before division so a close exactly at VWAP stays equal.
        distance = closes[i] * divisor - price_volume_day
        vwap_distance.append(float(distance / divisor) if divisor else None)
    rsi = _rsi14(c)
    stoch_rsi = [None]*n
    for i in range(27, n):
        window = rsi[i-13:i+1]
        hi, lo = max(window), min(window)
        stoch_rsi[i] = 100*(rsi[i]-lo)/(hi-lo) if hi != lo else 50.0
    fast, slow = _ema(c, 12), _ema(c, 26)
    macd = [a-b if a is not None and b is not None else None for a,b in zip(fast,slow)]
    macd_signal = _ema(macd, 9)
    histogram = [a-b if a is not None and b is not None else None for a,b in zip(macd,macd_signal)]
    return dict(ad=ad, adx=_rma(dx, 14), plus_di=pdi, minus_di=mdi,
                mfi=mfi, stoch_k=k, stoch_d=_sma(k, 3), vwap=vwap, vwap_distance=vwap_distance,
                volume_ma20=_sma(v, 20), atr14_rma=st,
                stochrsi_k=_sma(stoch_rsi, 3), alma50=_alma(c, 50), alma200=_alma(c, 200),
                macd_hist=histogram, psar_dir=_sar_direction(h,l,c))


def breakout_warnings(bars, values, impulse, reaction, index, level, up):
    """Price/volume evidence from candles closed by F."""
    def get(name, at):
        series = values.get(name, ())
        value = series[at] if 0 <= at < len(series) else None
        return value if value is not None and math.isfinite(value) else None

    sign = 1 if up else -1
    p = bars[impulse]
    opened, closed = float(p['o']), float(p['c'])
    atr = get('atr14_rma', impulse - 1)
    mean = get('volume_ma20', impulse - 1)
    reports = []
    if atr and mean and atr > 0 and mean > 0:
        distance = sign * (closed - float(level)) / atr
        volume_multiple = float(p['v']) / mean
        wick = (float(p['h']) - max(opened, closed) if up else min(opened, closed) - float(p['l']))
        if 0 < distance <= .25 and volume_multiple >= 1.5 and wick > abs(closed - opened):
            reports.append(dict(kind='effort_no_result', distance_atr=distance, volume_multiple=volume_multiple))
    if reaction is None:
        return reports

    current, previous = get('macd_hist', index), get('macd_hist', index - 1)
    if current is None or previous is None:
        return reports
    momentum = sign * (current - previous)
    if momentum > 0:
        return reports

    r = bars[reaction]
    mean = get('volume_ma20', reaction - 1)
    reaction_volume, confirmation_volume = float(r['v']), float(bars[index]['v'])
    if (mean and mean > 0 and reaction_volume >= 1.5 * mean and confirmation_volume < reaction_volume
            and sign * (float(r['c']) - float(r['o'])) < 0):
        reports.append(dict(kind='retest_high_volume_weak_momentum', reaction_volume=reaction_volume,
                            confirmation_volume=confirmation_volume, macd_change=momentum))
    vwap_distance = get('vwap_distance', index)
    if vwap_distance is not None and sign * vwap_distance < 0:
        reports.append(dict(kind='retest_offside_vwap_weak_momentum', vwap_distance=sign * vwap_distance,
                            macd_change=momentum))
    return reports


def quality_at(bars, values, index, up, seconds, model, *, ai_swing=False, bar_seconds=None):
    """Apply the required quality checks for the closed-candle model."""
    if seconds not in (300, 900) or model not in ('fixation','retest','hold'):
        raise ValueError('invalid candle model or timeframe')
    if model == 'hold':
        return dict(version=QUALITY_VERSION, applicable=False, ok=True, ready=True,
                    checks=[], text='Удержание: отдельные условия качества проверяются дополнительно')
    checks = []
    sign = 1 if up else -1

    def get(key, at=index):
        line = values.get(key, [])
        return line[at] if 0 <= at < len(line) else None

    def add(key, label, value, reference):
        ready = value is not None and math.isfinite(value)
        passed = bool(ready and (value > reference))
        checks.append(dict(check_id='quality.'+key, label=label,
                           value=float(value) if isinstance(value, Decimal) else value,
                           operator='>', reference=reference, ready=bool(ready), passed=passed))

    if seconds == 300 and model == 'fixation':
        value = get('stochrsi_k')
        add('stochrsi_k', 'StochRSI(14,14,3,3) K по направлению',
            value if up or value is None else 100-value, 90)
    elif seconds == 300:
        current = bars[index]
        span = Decimal(str(current['h'])) - Decimal(str(current['l']))
        previous = bars[index-1] if index else None
        previous_span = Decimal(str(previous['h'])) - Decimal(str(previous['l'])) if previous else 0
        add('range_expansion', 'Диапазон сигнальной / диапазон предыдущей',
            span/previous_span if previous_span > 0 else None, 2)
        a,b = get('alma50'),get('alma200')
        add('alma50_200', 'ALMA50 − ALMA200 по направлению',
            sign*(a-b) if a is not None and b is not None else None, 0)
    elif model == 'fixation':
        a = get('psar_dir')
        if ai_swing:
            add('sar_direction', 'Направление SAR(.02,.02,.2) на закрытии по сделке',
                sign*a if a is not None else None, 0)
        else:
            b = get('psar_dir',index-3)
            add('sar_change3', 'Изменение направления SAR(.02,.02,.2) за 3 свечи по сделке',
                sign*(a-b) if a is not None and b is not None and index >= 3 else None, 0)
        value = get('stoch_d')
        add('stochastic_d', 'Stochastic(14,3,3) D по направлению',
            value if up or value is None else 100-value, 60)
    else:
        value = get('macd_hist')
        add('macd_hist', 'MACD(12,26,9) histogram по направлению',
            sign*value if value is not None else None, 0)
    passed = sum(x['passed'] for x in checks)
    version = QUALITY_VERSION
    if seconds == 300 and model == 'fixation':
        version = 'intraday-fixation-quality-v3'
    elif seconds == 900:
        if model == 'retest':
            version = 'swing-retest-quality-v2'
        elif ai_swing and model == 'fixation':
            version = 'ai-swing-fixation-quality-v1'
    return dict(version=version, applicable=True, ok=all(x['passed'] for x in checks),
                ready=all(x['ready'] for x in checks), checks=checks,
                text=f'Пакет качества {(bar_seconds or seconds)//60}м/{model}: {passed}/{len(checks)}, обязательны все условия')


def swing_fixation_stochastic(quality, values, index, up, confirmed_at):
    if quality['ok'] or index < 1:
        return quality
    failed = [check for check in quality['checks'] if not check['passed']]
    if len(failed) != 1 or failed[0]['check_id'] != 'quality.stochastic_d' or not failed[0]['ready']:
        return quality
    comparison = failed[0]
    current = comparison['value']
    previous, leading = values['stoch_d'][index-1], values['stoch_k'][index]
    if not all(value is not None and math.isfinite(value) for value in (previous, leading)):
        return quality
    if not up:
        previous, leading = 100-previous, 100-leading
    if not (current > 50 and current > previous and leading > current):
        return quality
    revised = dict(comparison, passed=True, reference=50)
    growth = dict(comparison, check_id='quality.stochastic_d_growth',
                  label='Stochastic D по направлению выше предыдущей свечи', reference=previous, passed=True)
    lead = dict(comparison, check_id='quality.stochastic_k_lead',
                label='Stochastic K выше D по направлению', value=leading, reference=current, passed=True)
    return dict(quality, ok=True, ready=True, stochastic_confirmation=dict(send_before=confirmed_at+900),
                checks=[revised if check is comparison else check for check in quality['checks']]+[growth, lead],
                text='Закрепление 15м: Stochastic D выше 50, растёт по направлению и K опережает D')


def swing_fixation_weak_continuation(bars, index, breakout_index, up, atr):
    """Check whether a low-volume confirmation failed to extend a prior impulse."""
    if index <= breakout_index + 1:
        return None
    direction = 1 if up else -1
    extreme = 'h' if up else 'l'
    breakout_edge = Decimal(str(bars[breakout_index][extreme]))
    confirmation = bars[index]
    price = Decimal(str(confirmation['c']))
    volume = Decimal(str(confirmation['v']))
    half_atr = Decimal(str(atr)) / 2
    for candle in bars[breakout_index + 1:index]:
        edge = Decimal(str(candle[extreme]))
        advance = direction * (edge - breakout_edge)
        if advance < half_atr or direction * (price - edge) >= 0:
            continue
        opening, high, low, close, prior_volume = (
            Decimal(str(candle[key])) for key in ('o', 'h', 'l', 'c', 'v'))
        if high <= low or prior_volume <= 0:
            continue
        if 2 * direction * (close - opening) < high - low or 3 * volume > prior_volume:
            continue
        return dict(check_id='quality.swing_fixation_weak_continuation',
                    label='При объёме F до трети объёма импульса её закрытие должно достичь его экстремума',
                    value=str(price), operator='>=' if up else '<=', reference=str(edge),
                    ready=True, passed=False, impulse_opened=candle['t'],
                    breakout_extreme=str(breakout_edge), advance=str(advance),
                    half_atr=str(half_atr), confirmation_volume=str(volume), impulse_volume=str(prior_volume))
    return None


def swing_retest_participation(quality, packet, bars, index):
    checks = {check['check_id']: check for check in packet['checks']}
    stochastic = checks.get('indicator.Stochastic14_3_3')
    volume = checks.get('indicator.Volume_MA20')
    if not volume or not volume['ready']:
        return quality
    low_volume = volume['value'] < volume['reference']
    if stochastic and stochastic['ready']:
        against = int(stochastic['value'] < stochastic['reference']) + int(low_volume)
        passed = against <= 1
        evidence = dict(check_id='quality.swing_retest_participation',
                        label='Встречный Stochastic и объём ниже MA20: не больше одного условия',
                        value=against, operator='<=', reference=1, ready=True, passed=passed,
                        stochastic_direction=stochastic['value'], volume=volume['value'],
                        volume_ma20=volume['reference'])
        verdict = 'прошло' if passed else 'отказ: Stochastic против сделки и объём ниже MA20'
        quality = dict(quality, ok=passed, checks=[*quality['checks'], evidence],
                       text=quality['text']+'; объём и Stochastic: '+verdict)
    if not quality['ok'] or not low_volume or index < 20:
        return quality

    def body(bar):
        return abs(Decimal(str(bar['c'])) - Decimal(str(bar['o'])))

    current = body(bars[index])
    typical = median(body(bar) for bar in bars[index-20:index])
    passed = current >= typical
    evidence = dict(check_id='quality.swing_retest_body_volume',
                    label='При объёме ниже MA20 тело F не меньше медианы предыдущих 20 тел',
                    value=float(current), operator='>=', reference=float(typical), ready=True, passed=passed,
                    volume=volume['value'], volume_ma20=volume['reference'])
    verdict = 'прошло' if passed else 'отказ: малое тело подтверждающей свечи при объёме ниже MA20'
    return dict(quality, ok=passed, checks=[*quality['checks'], evidence],
                text=quality['text']+'; тело и объём: '+verdict)


def swing_retest_first_volume(quality, bars, index, up):
    """A weak first confirmation has to overcome an adverse reaction in volume."""
    if not quality['ok'] or index < 20:
        return quality
    reaction, confirmation = bars[index-1:index+1]
    close, high, low = (Decimal(str(reaction[key])) for key in ('c', 'h', 'l'))
    adverse = 2*close < high+low if up else 2*close > high+low
    if not adverse:
        return quality
    volume = Decimal(str(confirmation['v']))
    reaction_volume = Decimal(str(reaction['v']))
    average = sum(Decimal(str(bar['v'])) for bar in bars[index-20:index])/20
    reference = min(reaction_volume, Decimal('1.5')*average)
    passed = volume >= reference
    evidence = dict(check_id='quality.swing_retest_first_volume',
                    label='Объём F не меньше объёма встречной R либо 1,5 среднего за 20 свечей до F',
                    value=str(volume), operator='>=', reference=str(reference), ready=True, passed=passed,
                    reaction_volume=str(reaction_volume), prior_volume_mean=str(average))
    return dict(quality, ok=passed, checks=[*quality['checks'], evidence],
                text=quality['text'] if passed else quality['text']+'. Недостаточный объём F после встречной R')


def swing_retest_heavy_reaction(bars, index, reaction_index, up):
    """A heavy adverse test needs price and volume recovery from the same formation."""
    if reaction_index < 20:
        return []
    reaction = bars[reaction_index]
    opening, high, low, close, volume = (Decimal(str(reaction[key])) for key in ('o','h','l','c','v'))
    direction = 1 if up else -1
    if high <= low or direction*(close-opening) >= 0 or direction*(2*close-high-low) >= 0:
        return []
    average = sum(Decimal(str(row['v'])) for row in bars[reaction_index-20:reaction_index])/20
    if average <= 0 or volume < 4*average:
        return []

    confirmation = bars[index]
    price = Decimal(str(confirmation['c']))
    participation = Decimal(str(confirmation['v']))
    edge = high if up else low
    extension = direction*(price-edge)
    span = high-low
    return [
        dict(check_id='quality.swing_retest_heavy_reaction_volume',
             label='После всплеска встречного объёма R объём F не ниже объёма R',
             value=str(participation), operator='>=', reference=str(volume), ready=True,
             passed=participation>=volume, prior_volume_mean=str(average)),
        dict(check_id='quality.swing_retest_heavy_reaction_range',
             label='Закрытие F за направленным экстремумом R не меньше чем на её диапазон',
             value=str(extension), operator='>=', reference=str(span), ready=True,
             passed=extension>=span, reaction_extreme=str(edge), confirmation_close=str(price)),
    ]


def swing_retest_counter_momentum(values, index, up):
    """Reject a contrary Stochastic with a shrinking directional DI spread."""
    if index < 2:
        return None
    keys = ('plus_di','minus_di','stoch_k','stoch_d')
    if any(len(values.get(key, ())) <= index for key in keys):
        return None
    plus, minus = (values[key][index-2:index+1] for key in keys[:2])
    k, d = (values[key][index] for key in keys[2:])
    if any(value is None or not math.isfinite(value) for value in (*plus,*minus,k,d)):
        return None
    sign = 1 if up else -1
    spread = [sign*(p-m) for p,m in zip(plus,minus)]
    stochastic = sign*(k-d)
    if stochastic < 0 and spread[0] > spread[1] > spread[2]:
        return dict(check_id='quality.swing_retest_counter_momentum',
                    label='При снижающемся перевесе DI Stochastic K−D по сделке должен быть неотрицательным',
                    value=stochastic, operator='>=', reference=0, ready=True, passed=False,
                    directional_di=spread)
    return None


def intraday_retest_counterflow(bars, index, reaction, up):
    """Reject a fresh confirmation that has not absorbed heavier adverse volume."""
    if index < 20 or not 2 <= index-reaction <= 5:
        return None
    recent = bars[index-5:index]
    timestamps = [datetime.fromisoformat(str(bar['t']).replace('Z', '+00:00')).timestamp()
                  for bar in [*recent, bars[index]]]
    if any(end-start != 300 for start,end in zip(timestamps,timestamps[1:])):
        return None
    current = Decimal(str(bars[index]['v']))
    average = sum(Decimal(str(bar['v'])) for bar in bars[index-20:index])/20
    if 2*current >= 3*average:
        return None
    sign = 1 if up else -1
    recent_flow, _ = _ad_flow(recent)
    if sign*recent_flow >= 0:
        return None
    heavier = []
    for bar in bars[reaction+1:index]:
        close, high, low, volume = (Decimal(str(bar[key])) for key in ('c','h','l','v'))
        if sign*(2*close-high-low) < 0 and volume > current:
            heavier.append(volume)
    if not heavier:
        return None
    flow, total = _ad_flow(bars[reaction+1:index+1])
    if sign*flow > 0:
        return None
    return dict(check_id='quality.intraday_retest_counterflow',
                label='Объём F не меньше 1,5 среднего при невосстановленном встречном A/D после R',
                value=str(current), operator='>=', reference=str(Decimal('1.5')*average),
                ready=True, passed=False, adverse_volume=str(max(heavier)),
                recent_signed_ad=float(sign*recent_flow), directed_ad_fraction=float(sign*flow/total))


def intraday_hourly_volume(bars, index, reaction, up, hourly, when, atr, *, model):
    """Require hourly continuation when all three volume windows still oppose the entry."""
    if index < 20 or hourly is None:
        return None
    sign = 1 if up else -1
    recent = sign*_ad_flow(bars[index-5:index])[0]
    longer = sign*_ad_flow(bars[index-20:index])[0]
    if recent >= 0 or longer >= 0:
        return None

    from entry_holding_quality import _full_hours, stamp

    closes = hourly['times']
    j = bisect_right(closes,when)-1
    if j < 2 or when-closes[j] >= 3600:
        return None
    hours, ends = hourly['bars'][j-2:j+1], closes[j-2:j+1]
    if not _full_hours(hours,ends) or any(end-stamp(bar['t']) != 3600 for bar,end in zip(hours,ends)):
        return None
    advance = sign*(Decimal(str(hours[-1]['c']))-Decimal(str(hours[0]['o'])))
    if advance >= Decimal(str(atr)):
        return None
    from_test = sign*_ad_flow(bars[reaction:index+1])[0]
    if from_test >= 0:
        return None
    return dict(check_id=f'quality.intraday_{model}_hourly_volume',
                label='При встречном A/D ход трёх закрытых H1 по сделке не меньше ATR H1',
                value=str(advance), operator='>=', reference=str(atr), ready=True, passed=False,
                signed_ad_5=float(recent), signed_ad_20=float(longer),
                signed_ad_reaction_to_confirmation=float(from_test), hourly_closed_at=ends[-1],
                flow_started_at=bars[reaction]['t'])


def retest_accumulation_quality(quality, bars, values, reaction, index, up):
    if not quality['ok'] or not values.get('ad'):
        return quality
    change, volume = _ad_flow(bars[reaction+1:index+1])
    if volume <= 0:
        return quality
    directed = change if up else -change
    passed = 3*directed >= -volume
    check = dict(check_id='quality.retest_ad_since_reaction',
                 label='Направленный A/D от ретеста к F / объём этих свечей',
                 value=float(directed/volume), operator='>=', reference=-1/3,
                 passed=passed, ready=True, directional_ad=float(directed), volume=float(volume))
    verdict = 'прошёл' if passed else 'отказ: A/D против сделки больше трети объёма'
    return dict(quality, ok=passed, checks=[*quality['checks'], check],
                text=quality['text']+'; A/D от ретеста: '+verdict)


def _directional_retest_ranges(bars, index, up, atr_floor, reaction_age, elapsed):
    """Measure three directional candles inside the initial two H1 periods."""
    if index < 17 or reaction_age < 3 or not 0 < elapsed <= 7200:
        return None
    window = bars[index-17:index+1]
    if any(bar.get('_history_gap') or bar.get('isComplete') is False
           or bar.get('closed') is False for bar in window):
        return None
    times = [datetime.fromisoformat(str(bar['t']).replace('Z', '+00:00')).timestamp()
             for bar in window]
    if any(b-a != 300 for a,b in zip(times,times[1:])):
        return None
    recent = window[-3:]
    direction = 1 if up else -1
    opens = [Decimal(str(bar['o'])) for bar in recent]
    closes = [Decimal(str(bar['c'])) for bar in recent]
    if (any(direction*(close-opened) <= 0 for opened,close in zip(opens,closes))
            or any(direction*(b-a) <= 0 for a,b in zip(closes,closes[1:]))):
        return None

    def range_of(block):
        return (max(Decimal(str(bar['h'])) for bar in block)
                - min(Decimal(str(bar['l'])) for bar in block))

    span = range_of(recent)
    typical = median(range_of(window[j:j+3]) for j in range(0,15,3))
    body = direction*(closes[-1]-opens[0])
    if typical > 0 and span > 2*typical and span >= atr_floor and 3*body >= 2*span:
        return span, typical
    return None


def _retest_second_leg(bars, index, up, atr, reaction_age, elapsed):
    """Check a new close beyond the entire retest after a push and a pullback."""
    if not 6 <= reaction_age <= 12 or not 0 < elapsed <= 3600 or index < reaction_age or atr <= 0:
        return None
    window = bars[index-reaction_age:index+1]
    if any(bar.get('_history_gap') or bar.get('closed') is False
           or bar.get('isComplete') is False for bar in window):
        return None
    opened_at = [datetime.fromisoformat(str(bar['t']).replace('Z', '+00:00')).timestamp()
                 for bar in window]
    if any(later-earlier != 300 for earlier,later in zip(opened_at, opened_at[1:])):
        return None
    sign = 1 if up else -1
    closes, opens, extremes, opposite = (
        [sign * Decimal(str(bar[key])) for bar in window]
        for key in ('c', 'o', 'h' if up else 'l', 'l' if up else 'h'))
    bodies = [close-opened for close,opened in zip(closes, opens)]
    distance = closes[-1]-closes[0]
    span = extremes[-1]-opposite[-1]
    if (closes[-1] <= max(extremes[:-1]) or min(bodies[-3:]) <= 0
            or not closes[-3] < closes[-2] < closes[-1]
            or 3*bodies[-1] < 2*span or 2*distance > 3*atr):
        return None
    # Leave three advancing candles after the pullback low (high for a short).
    best = None
    for peak in range(1,len(window)-4):
        first_leg = closes[peak]-closes[0]
        if 2*first_leg < atr:
            continue
        valley = min(range(peak+1,len(window)-3), key=closes.__getitem__)
        pullback = closes[peak]-closes[valley]
        second_leg = closes[-1]-min(opposite[valley:])
        if atr/8 <= pullback < first_leg and 2*second_leg >= atr:
            best = second_leg if best is None else max(best,second_leg)
    return best


def retest_range_reference(quality, bars, index, up, atr, confirmed_at, *,
                           reaction_age=0, reaction_closed_at=None):
    # The usual adjacent-bar expansion remains sufficient. The other
    # reference applies only when that comparison is the sole refusal.
    if quality['ok'] or index < 5:
        return quality
    failed = [check for check in quality['checks'] if not check['passed']]
    if (len(failed) != 1 or failed[0]['check_id'] != 'quality.range_expansion'
            or not failed[0]['ready']):
        return quality

    def width(bar):
        return Decimal(str(bar['h'])) - Decimal(str(bar['l']))

    def body(bar):
        return Decimal(str(bar['c'])) - Decimal(str(bar['o']))

    previous, current = bars[index-1:index+1]
    previous_body = body(previous)
    typical = median(width(bar) for bar in bars[index-5:index])
    recent_width = width(current)
    atr_floor = Decimal(atr) / 2
    proof = dict(median_span=str(typical), confirmation_span=str(recent_width),
                 atr_floor=str(atr_floor), send_before=confirmed_at+300)
    label = 'Диапазон F / медиана предыдущих 5 диапазонов'
    text = 'Ретест 5м: диапазон подтверждён по пяти свечам и половине ATR H1'
    if not ((previous_body if up else -previous_body) > 0
            and abs(previous_body)*2 < width(previous)
            and abs(body(current)) > abs(previous_body)
            and typical > 0 and recent_width > typical*2 and recent_width >= atr_floor):
        combined = (_directional_retest_ranges(bars,index,up,atr_floor,reaction_age,
                                             confirmed_at-reaction_closed_at)
                    if reaction_closed_at is not None else None)
        if combined is None:
            second_leg = (_retest_second_leg(bars,index,up,2*atr_floor,reaction_age,
                                            confirmed_at-reaction_closed_at)
                          if reaction_closed_at is not None else None)
            if second_leg is None:
                return quality
            proof = dict(second_leg=str(second_leg), atr_floor=str(atr_floor),
                         reaction_closed_at=reaction_closed_at, send_before=confirmed_at+300)
            comparison = failed[0]
            revised = dict(comparison, passed=True, value=str(second_leg), operator='>=',
                           reference=str(atr_floor), original_ratio=comparison['value'],
                           label='Продолжение после отката ≥ половины ATR H1')
            return dict(quality, ok=True, ready=True, range_reference=proof,
                        checks=[revised if check is comparison else check for check in quality['checks']],
                        text='Ретест 5м: подтверждён новый импульс после отката')
        recent_width, typical = combined
        proof.update(median_span=str(typical), confirmation_span=str(recent_width),
                     bars_per_block=3, reaction_closed_at=reaction_closed_at)
        label = 'Диапазон 3 направленных свечей / медиана предыдущих 5 групп по 3 свечи'
        text = 'Ретест 5м: три направленные свечи подтвердили расширение диапазона'
    comparison = failed[0]
    revised = dict(comparison, passed=True, value=float(recent_width/typical),
                   label=label, original_ratio=comparison['value'])
    return dict(quality, ok=True, ready=True, range_reference=proof,
                checks=[revised if check is comparison else check for check in quality['checks']],
                text=text)


def retest_hourly_break(quality, hourly, up, confirmed_at):
    from entry_holding_quality import breakout_at

    failed = [check for check in quality['checks'] if not check['passed']]
    if len(failed) != 1 or failed[0]['check_id'] != 'quality.alma50_200' or not failed[0]['ready']:
        return quality
    hour = breakout_at(hourly, confirmed_at, up)
    if not hour:
        return quality
    previous = failed[0]
    proof = dict(hour, original_alma_difference=previous['value'], send_before=confirmed_at + 300)
    check = dict(check_id='quality.retest_hourly_break',
                 label='Закрытие H1 за экстремумом предыдущей H1 по направлению сделки',
                 value=hour['hourly_close'], operator='>' if up else '<', reference=hour['previous_extreme'],
                 ready=True, passed=True)
    return dict(quality, ok=True, retest_hourly_break=proof,
                checks=[check if old is previous else old for old in quality['checks']],
                text='Ретест 5м: направление подтверждено пробоем на H1')


def apply_quality(packet, quality):
    """Preserve the base vote evidence and make all quality checks mandatory."""
    result = dict(packet)
    result.update(base_ok=bool(packet['ok']), quality=quality,
                  ok=bool(packet['ok'] and quality['ok']),
                  ready=bool(packet.get('ready') and quality['ready']),
                  checks=list(packet.get('checks',[]))+list(quality['checks']),
                  text=packet['text']+'; '+quality['text'] if packet.get('checks') else quality['text'])
    return result


def _ad_flow(bars):
    """Exact signed volume flow on a closed candle interval."""
    change = Fraction(0)
    total = Fraction(0)
    for bar in bars:
        high, low, close, volume = (Fraction(str(bar[key])) for key in ('h', 'l', 'c', 'v'))
        total += volume
        if high > low:
            change += (2 * close - high - low) * volume / (high - low)
    return change, total


def _ad_change3(bars, index):
    if index < 3:
        return None
    return float(_ad_flow(bars[index-2:index+1])[0])


def at(bars, values, index, up, seconds, *, model=None):
    """Base packet: 5m A/D for retest and hold, any four of six on 15m."""
    if seconds not in (300, 900):
        raise ValueError('entry strategy requires 5m or 15m')
    sign = 1 if up else -1
    checks = []

    def add(key, value, operator, reference):
        ready = value is not None and reference is not None
        ready = ready and math.isfinite(value) and math.isfinite(reference)
        passed = ready and (value > reference if operator == '>' else value >= reference)
        checks.append(dict(check_id='indicator.' + key, value=value,
                           operator=operator, reference=reference,
                           ready=bool(ready), passed=bool(passed)))

    def get(key):
        return values[key][index]

    change = _ad_change3(bars, index)
    if seconds == 300:
        required = 0
        if model != 'fixation':
            add('AD_change3', sign * change if change is not None else None, '>', 0)
            required = 1
    else:
        a, b = get('plus_di'), get('minus_di')
        add('DI14', sign * (a-b) if a is not None and b is not None else None, '>', 0)
        add('ADX14', get('adx'), '>=', 20)
        mfi = get('mfi')
        add('MFI14', mfi if up or mfi is None else 100-mfi, '>=', 50)
        distance = get('vwap_distance')
        add('VWAP_day', sign * distance if distance is not None else None, '>', 0)
        a, b = get('stoch_k'), get('stoch_d')
        add('Stochastic14_3_3', sign * (a-b) if a is not None and b is not None else None, '>', 0)
        add('Volume_MA20', float(bars[index]['v']), '>', get('volume_ma20'))
        required = 4
    votes = sum(c['passed'] for c in checks)
    raw = {key: value[index] for key, value in values.items()}
    raw['ad_change3'] = change
    return dict(ok=votes >= required, ready=sum(c['ready'] for c in checks) >= required,
                passed=votes, required=required, checks=checks,
                raw=raw,
                text=f'Базовые индикаторы: {votes}/{len(checks)}, нужно {required}')
