"""Instrument-independent entry admission. Never controls exits or existing orders.

Thresholds come from the 2021–2026 review documented in
docs/entry-filter-release-20261129.md. An improvement is not a profit guarantee.
Only closed bars supplied by quant_strategies are accepted here.
"""
import math
from statistics import mean, pstdev
from .quant_momentum import SESSION_FAMILIES, SWING_FAMILY

VERSION = 'quant-entry-quality-20261129-v1'
# Direction-normalized values: one policy per strategy for every instrument,
# both horizons and both directions. No ticker/account/calendar lookup.
POLICIES = {
    'noise_area': (('change10_atr', '>=', 2.4509),),
    'bb20_reentry': (('atr_pct', '>=', .2128),),
    'connors_rsi2': (('volume_relative20', '<=', 2.5554),),
    'double_seven': (('willr14', '>=', -49.5935), ('width_relative50', '>=', .7857)),
    'ibs_one_bar': (('width_relative50', '>=', .9802), ('prior_extreme20_atr', '>=', -3.9468)),
    'elder_three_screens': (),  # Explicit three screens; no fitted filters from other families.
    **{family: () for family in (*SESSION_FAMILIES, SWING_FAMILY)},
}
LABELS = {
    'change10_atr': 'Движение за 10 свечей по направлению сделки / ATR14',
    'atr_pct': 'ATR14 в процентах цены',
    'volume_relative20': 'Объём сигнальной / средний объём 20 предыдущих свечей',
    'willr14': 'Williams %R14 по направлению сделки (шорт: −100 − %R)',
    'width_relative50': 'Ширина Bollinger20 / её средняя за 50 свечей',
    'prior_extreme20_atr': 'Закрытие относительно экстремума 20 предыдущих свечей по направлению / ATR14',
}


def features(bars, atr, *, _widths=None):
    """Small pure-Python calculation: no pandas/TA-Lib and no extra bar fetches."""
    if len(bars) < 69 or not math.isfinite(atr) or atr <= 0:
        return {}
    c = [float(b['c']) for b in bars[-69:]]
    price = c[-1]
    widths = [4*pstdev(c[i-19:i+1])/mean(c[i-19:i+1]) for i in range(19, len(c))] if _widths is None else _widths[-50:]
    average_width = mean(widths)
    volume_mean = mean(float(b['v']) for b in bars[-21:-1])
    high = max(float(b['h']) for b in bars[-14:])
    low = min(float(b['l']) for b in bars[-14:])
    willr = -100*(high-price)/(high-low) if high > low else None
    common = dict(atr_pct=100*atr/price,
                  volume_relative20=float(bars[-1]['v'])/volume_mean if volume_mean > 0 else None,
                  width_relative50=widths[-1]/average_width if average_width > 0 else None)
    out = {}
    for side in (1, -1):
        edge = (max(float(b['h']) for b in bars[-21:-1]) if side == 1
                else min(float(b['l']) for b in bars[-21:-1]))
        out[side] = dict(common, change10_atr=side*(price-c[-11])/atr,
                         willr14=(-50+side*(willr+50)) if willr is not None else None,
                         prior_extreme20_atr=side*(price-edge)/atr)
    return out


def checks(family, side, packet=None):
    if family not in POLICIES or side not in (-1, 1):
        raise ValueError('Неизвестная стратегия или направление фильтра')
    packet = packet or {}
    valid = packet.get('entry_filter_version') == VERSION
    values = packet.get('entry_features', {}).get(side, {}) if valid else {}
    result = []
    for key, operator, threshold in POLICIES[family]:
        value = values.get(key)
        ready = isinstance(value, (int, float)) and math.isfinite(value)
        passed = ((value >= threshold if operator == '>=' else value <= threshold) if ready else None)
        result.append(dict(check_id='entry_filter.'+key, label=LABELS[key], value=value if ready else None,
                           operator=operator, reference=threshold, ready=ready, passed=passed))
    return result


def allowed(family, side, packet):
    return all(c['ready'] and c['passed'] for c in checks(family, side, packet))


def rejection(family, side, packet):
    failed = [c for c in checks(family, side, packet) if not c['ready'] or not c['passed']]
    if not failed:
        return None
    return 'Фильтр входа: '+ '; '.join(
        c['label']+(': нет данных' if not c['ready'] else
            f": {c['value']:.4f}, требуется {c['operator']} {c['reference']}") for c in failed)
