"""Explain current screen evidence without changing strategy decisions or orders."""
import math
from vendor import quant_elder as elder
from vendor.quant_strategies import closed_bars


def explain(data):
    now = data['now']
    context = data.get('contexts') or {}
    slow = closed_bars(context.get('fourHour', []), 14400, now)
    hourly = closed_bars(context.get('hourly', []), 3600, now)
    labels = ['Экран 1 · тренд 4ч', 'Экран 2 · откат 1ч', 'Экран 3 · вход 15м']
    evidence = elder.screens(context.get('fourHour', []), context.get('hourly', []), data['bars'], now)
    if not evidence:
        details = [f'Закрытых свечей: {len(slow)}; нужно от {elder.MIN_SLOW}',
                   f'Закрытых свечей: {len(hourly)}; нужно от {elder.MIN_HOURLY}',
                   'Ожидание свежей закрытой 15м свечи и готовности старших экранов']
        return [dict(label=label, detail=detail, state='unavailable') for label, detail in zip(labels, details)]
    slope, force = evidence['macd_slope'], evidence['force2']
    side = 1 if slope > 0 else -1 if slope < 0 else 0
    pullback = bool(side and side * force < 0)
    quote = data.get('live') or {}
    price, quote_at = quote.get('price', 0), quote.get('time', 0)
    fresh = bool(price > 0 and math.isfinite(price) and 0 <= now - quote_at <= 30)
    trigger = elder.boundary(evidence['high'] if side == 1 else evidence['low'], data['tick'], side or 1)
    crossed = bool(side and fresh and side * (price - trigger) >= 0)
    direction = '▲ вверх / лонг' if side == 1 else '▼ вниз / шорт' if side == -1 else 'направление не определено'
    entry_detail = ('Ожидание свежей котировки (не старше 30 секунд)' if not fresh else
                    f'Цена {price:g}; пробой {"выше" if side == 1 else "ниже"} {trigger:g}' if side else
                    'Ожидание направления первого экрана')
    return [dict(label=labels[0], detail=f'MACD (12,26,9): {direction}', state='ready' if side else 'waiting'),
            dict(label=labels[1], detail=f'Force Index (2): {force:g}. '+('Откат подтверждён' if pullback else 'Ожидание отката против тренда'), state='ready' if pullback else 'waiting'),
            dict(label=labels[2], detail=entry_detail, state='ready' if crossed and pullback else 'waiting')]
