"""Explain current screen evidence without changing strategy decisions or orders."""
import math
import elder_strategy as elder
from elder_strategy import closed_bars


def explain(data):
    now = data['now']
    cfg = elder.settings(data.get('elder'))
    min_slow, min_middle = elder.minimums(cfg)
    context = data.get('contexts') or {}
    slow = closed_bars(context.get('fourHour', []), elder.TIMEFRAMES[cfg['trendTf']], now)
    hourly = closed_bars(context.get('hourly', []), elder.TIMEFRAMES[cfg['pullbackTf']], now)
    labels = [f"Экран 1 · тренд {elder.label(cfg['trendTf'])}", f"Экран 2 · откат {elder.label(cfg['pullbackTf'])}", f"Экран 3 · вход {elder.label(cfg['entryTf'])}"]
    evidence = elder.screens(context.get('fourHour', []), context.get('hourly', []), data['bars'], now, cfg)
    if not evidence:
        details = [f'Закрытых свечей: {len(slow)}; нужно от {min_slow}',
                   f'Закрытых свечей: {len(hourly)}; нужно от {min_middle}',
                   f"Ожидание свежей закрытой {elder.label(cfg['entryTf'])} свечи и готовности старших экранов"]
        return [dict(label=label, detail=detail, state='unavailable') for label, detail in zip(labels, details)]
    slope, force = evidence['macd_slope'], evidence['force2']
    side = 1 if slope > 0 else -1 if slope < 0 else 0
    pullback = bool(side and side * force < 0)
    quote = data.get('live') or {}
    price, quote_at = quote.get('price', 0), quote.get('time', 0)
    fresh = bool(price > 0 and math.isfinite(price) and 0 <= now - quote_at <= 30)
    trigger = elder.boundary(evidence['high'] if side == 1 else evidence['low'], data['tick'], side or 1, cfg)
    crossed = bool(side and fresh and side * (price - trigger) >= 0)
    direction = '▲ вверх / лонг' if side == 1 else '▼ вниз / шорт' if side == -1 else 'направление не определено'
    entry_detail = ('Ожидание свежей котировки (не старше 30 секунд)' if not fresh else
                    f'Цена {price:g}; пробой {"выше" if side == 1 else "ниже"} {trigger:g}' if side else
                    'Ожидание направления первого экрана')
    if crossed and pullback:
        try:
            stop = elder.stop_price(evidence, data['tick'], side, cfg, price)
            if side * (price-stop) <= 0:
                raise ValueError('Стоп по неверную сторону входа')
        except ValueError:
            crossed = False
            entry_detail += '; выбранный стоп недопустим для этой цены — проверьте параметры стопа'
    return [dict(label=labels[0], detail=f"MACD ({cfg['macdFast']},{cfg['macdSlow']},{cfg['macdSignal']}): {direction}", state='ready' if side else 'waiting'),
            dict(label=labels[1], detail=f"Force Index ({cfg['forcePeriod']}): {force:g}. "+('Откат подтверждён' if pullback else 'Ожидание отката против тренда'), state='ready' if pullback else 'waiting'),
            dict(label=labels[2], detail=entry_detail, state='ready' if crossed and pullback else 'waiting')]
