"""Familiar detailed report, using only the actual current model outputs.

Persisted v4 results can be formatted without recalculating their forecasts.
Diagnostic scores are never converted into success probabilities.
"""
from math import isfinite, sqrt
from utils import tf_label, human_time
from forecast_routes import build_level_plan


def _number(value, digits=6):
    if value is None or not isfinite(float(value)):
        return 'нет данных'
    return f'{float(value):.{digits}f}'.rstrip('0').rstrip('.')


def _prob(value):
    return 'нет данных' if value is None else f'{value:.1%}'


def _relative(price, origin):
    return f'{_number(price)} ({100*(price/origin-1):+.2f}%)'


def _timing(timing, tf_hours):
    if not timing or timing.get('median') is None:
        return 'не оценено: нет завершивших событие траекторий'
    return (f"медиана {_number(timing['median'], 1)} баров ({human_time(timing['median'], tf_hours)}); "
            f"P10–P90 {_number(timing.get('p10'), 1)}–{_number(timing.get('p90'), 1)} баров")


def _section(lines, title):
    lines.extend(['', '  '+title, '  '+'─'*62])


def _chain(nodes, origin):
    return 'S₀ ('+_number(origin)+')'+''.join(
        ' → '+node['arrow']+' '+_number(node['price']) for node in nodes)


def format_report(data):
    origin = float(data['S0'])
    tf_hours = float(data['tf_hours'])
    tf = tf_label(tf_hours)
    forecast = data['forecast']
    hmm, bayes = data['hmm'], data['bayes']
    itinerary = data.get('route', {})
    # The DB drops median_path; central_curve is the SAME persisted forecast.
    curve = forecast.get('median_path', itinerary.get('central_curve', []))
    nodes = itinerary.get('primary_route', [])
    horizon = int(data['forecast_horizon'])
    endpoint = float(curve[-1]) if len(curve) else None
    direction = forecast['direction']
    direction_ru = {'UP':'ВВЕРХ', 'DOWN':'ВНИЗ', 'FLAT':'БОКОВОЙ'}[direction]
    trend = data.get('senior_trend', {})
    lines = ['═'*64, f'  📘 Математика #{tf} ({data.get("ticker", "")})', '═'*64,
             f'  Версия: {data.get("model_version", "")}',
             f'  Цена: {_number(origin)}',
             f'  История: {data["period_start"]} — {data["period_end"]}',
             f'  Свечей в CSV: {data["n_bars"]}; размер свечи: {tf}',
             f'  Горизонт модели: {horizon} баров ({human_time(horizon, tf_hours)} номинального времени)',
             '  Входные данные: только OHLCV. Индикаторы рассчитаны самостоятельно.',
             '  ❗ НЕ ЯВЛЯЕТСЯ ИНВЕСТИЦИОННОЙ РЕКОМЕНДАЦИЕЙ ❗',
             f'  📡 Структурный контекст ZigZag: {trend.get("direction", "нет данных")}; '
             f'волна {_number(trend.get("wave_extent_pct"), 2)}%.',
             f'  🎯 Итоговое направление: {direction_ru} ({direction}); источник — прогнозное распределение.']

    _section(lines, '1. 🎯 УРОВНИ И ВЕРОЯТНОСТЬ КАСАНИЯ')
    lines += ['  СИЛЬНЫЕ УРОВНИ: отбор по силе на каждом ТФ; пивоты исключены.',
              '  Сила определяет отбор. Сортировка строк по цене — только для чтения таблицы.',
              '  P кас. — достижение по модельным закрытиям за горизонт, без структурной отмены.',
              '  Срок — медиана первого достижения среди путей, достигших уровня до отмены.']
    corridor = hmm.get('corridor', {})
    measured = {(level['price'], level.get('source_tf')):level for level in data.get('levels', [])}
    for frame, group in data.get('levels_by_tf', {}).items():
        selected = group.get('resistances', []) + group.get('supports', [])
        table = [measured.get((level['price'], level.get('source_tf')), level) for level in selected]
        table.append(dict(price=origin, current=True))
        lines += [f'\n  ТФ {frame}',
                  f'  Сохранено: сопротивлений {len(group.get("resistances", []))}; '
                  f'поддержек {len(group.get("supports", []))}.',
                  '  Тип                 Цена       ±%    Сила   P кас.  Срок, бар  Кор',
                  '  '+'─'*67]
        for key, label in [('resistances','Сопротивления'), ('supports','Поддержки')]:
            selection = group.get('selection', {}).get(key)
            if selection:
                lines.append(f'  {label}: запрошено {selection["requested"]}; '
                             f'сильных кандидатов {selection["available"]}; выбрано {selection["selected"]}.')
                if selection['shortfall']:
                    lines.append(f'    До полного набора не хватает {selection["shortfall"]}; слабые уровни не подставлены.')
        for level in sorted(table, key=lambda item:item['price'], reverse=True):
            price = level['price']
            if level.get('current'):
                lines.append(f'  Текущая       {_number(price):>12}    +0.00%       —        —          0    —')
                continue
            side = 'Сопротивление' if price > origin else 'Поддержка'
            touch = _prob(level.get('p_touch'))
            timing = level.get('touch_time_bars') or {}
            inside = ('✓' if corridor.get('lower', float('inf')) <= price <=
                      corridor.get('upper', float('-inf')) else '')
            lines.append(f'  {side:<13} {_number(price):>12} {100*(price/origin-1):+8.2f}% '
                         f'{level.get("power", 0):7.3f} {touch:>8} '
                         f'{_number(timing.get("median"), 1):>10} {inside:>4}')
            lines.append(f'    визиты {level.get("visits", 0)}; пробои {level.get("breaks", 0)}; '
                         f'смена полярности {"да" if level.get("polarity_flip") else "нет"}')
    if corridor:
        lines.append(f'  Коридор HMM P10–P90: [{_number(corridor.get("lower"))}, '
                     f'{_number(corridor.get("upper"))}]; «Кор» ✓ — уровень внутри него.')
    lines.append('\n  📊 ОБЪЁМНЫЕ ЗОНЫ (Volume Profile):')
    for key, label in [('VAH','верхняя граница зоны стоимости'), ('POC','точка контроля'),
                       ('VAL','нижняя граница зоны стоимости')]:
        value = data.get('vp', {}).get(key)
        if value is not None:
            lines.append(f'    {key} ({label}): {_relative(value, origin)}')
    anchor = data.get('vp', {}).get('sig_extremum') or {}
    if anchor:
        lines.append(f'  Начало профиля: {anchor.get("type", "экстремум")} '
                     f'{_number(anchor.get("price"))}, {anchor.get("n_bars_from_extremum")} баров назад.')
    lines.append('  Профиль — оценка по OHLCV, не биржевой профиль всех сделок по ценам.')

    _section(lines, '2. 📊 МАРКОВСКАЯ МОДЕЛЬ И РАСПРЕДЕЛЕНИЕ ЦЕНЫ')
    lines += [f'  РЕЖИМ РЫНКА: {hmm["current_regime"]}; реализация: {hmm["backend"]}',
              f'  Оценка определённости режима: {hmm["conf_hmm"]:.3f}. Это не вероятность успешного прогноза.',
              f'  Медиана HMM к концу горизонта: {_number(hmm.get("target"))}',
              f'  Ансамбль: P10 {_number(forecast["P10"][-1])}; медиана {_number(endpoint)}; '
              f'P90 {_number(forecast["P90"][-1])}.',
              '  События для всех методов: выше +0,3%, ниже −0,3%, между ними к концу горизонта.']
    for method, probability in data['model_probs'].items():
        lines.append(f'    {method}: рост {probability["p_up"]:.1%}; '
                     f'падение {probability["p_down"]:.1%}; внутри ±0,3% {probability["p_flat"]:.1%}')
    lines.append('  Это вероятности модели, не подтверждённая частота успешных прогнозов.')

    _section(lines, '3. ⚡ НАПРАВЛЕНИЕ ПЕРВОГО ШАГА И ПРОГНОЗНЫЙ МАРШРУТ')
    level_plan = itinerary.get('level_plan')
    if level_plan is None:
        level_plan = build_level_plan(data.get('levels', []), origin, direction)
    if level_plan:
        lines += ['  ПОЛНАЯ КАРТА УРОВНЕЙ ПО НАПРАВЛЕНИЮ:', '  '+_chain(level_plan, origin),
                  '  Все отобранные уровни, включая дальние и маловероятные; это не порядок будущих разворотов.']
        for target in level_plan:
            lines.append(f'    {target["step"]}. {_relative(target["price"], origin)} '
                         f'[{target.get("source_tf", "")}]: касание за горизонт '
                         f'{_prob(target.get("p_touch"))}; до отмены '
                         f'{_prob(target.get("p_before_invalidation"))}.')
        lines.append('  Центральный сценарий ниже — отдельный расчёт, он не обязан достигнуть всех этих уровней.')
    if nodes:
        first = nodes[0]
        lines += [f'  Первый шаг: {first["arrow"]} к {_relative(first["price"], origin)}.',
                  f'  Вероятность первого шага: {_prob(first.get("p_sequence"))}.',
                  '  Основной сценарий: '+_chain(nodes, origin)]
        phases = {'advance':'движение по сценарию', 'correction':'откат', 'flat':'боковое движение'}
        for node in nodes:
            speed = node.get('speed_pct_per_bar')
            speed_text = ('не выделяется внутри одного бара' if speed is None
                          else f'{speed:+.3f}% за бар')
            kind = ('сильный уровень '+str(node.get('source_tf') or '') if node['kind']=='level'
                    else 'конечная точка центральной кривой, не отдельный уровень' if node['kind']=='endpoint'
                    else 'прогнозный разворот центральной кривой')
            lines += [f'\n  Шаг {node["step"]}: {phases[node["phase"]]} до {_relative(node["price"], origin)}.',
                      f'    Основание: {kind}.',
                      f'    От предыдущей точки: {node["distance_pct"]:+.2f}%; скорость {speed_text}.',
                      f'    Положение на центральной кривой: бар {node["forecast_bar"]} '
                      f'({human_time(node["forecast_bar"], tf_hours)} от начала).',
                      f'    Вероятность последовательного прохождения шагов 1–{node["step"]}: '
                      f'{_prob(node.get("p_sequence"))}.',
                      f'    Первый проход всей этой последовательности: '
                      f'{_timing(node.get("sequence_touch_bars"), tf_hours)}.']
        if not any(node['phase']=='correction' for node in nodes):
            lines.append('  Значимого отката на центральной кривой нет; дополнительные развороты не дорисованы.')
        lines += ['  Порядок и скорость — геометрия центральной прогнозной кривой.',
                  '  Срок первого прохода — отдельное распределение по завершившим шаги траекториям.',
                  '  Вероятности последовательности учитывают порядок модельных закрытий, не внутрисвечные тени.']
    else:
        lines.append('  Пошаговый маршрут в этом сохранённом расчёте отсутствует; из списка уровней он не выдумывается.')

    _section(lines, '4. 🏁 ГОНКА УРОВНЕЙ')
    race = data.get('racing', {}).get('level_race') or {}
    if race.get('available'):
        lines += [f'  Ближайший из отобранных сильных сверху: {_relative(race["upper"]["price"], origin)}.',
                  f'  Ближайший из отобранных сильных снизу: {_relative(race["lower"]["price"], origin)}.',
                  f'  Сначала верхний: {_prob(race["p_upper_first"])}; '
                  f'сначала нижний: {_prob(race["p_lower_first"])}; '
                  f'ни один за горизонт: {_prob(race["p_neither"])}.',
                  f'  Достижение без учёта порядка: верхний {_prob(race["p_upper_touch"])}; '
                  f'нижний {_prob(race["p_lower_touch"])}.',
                  '  Первые три события взаимоисключающие; их сумма 100%.',
                  '  Расчёт по тем же взвешенным траекториям закрытий, без структурной отмены.']
    elif race:
        lines.append('  Для гонки нужны сильные уровни по обе стороны цены; одной стороны нет.')
    else:
        lines.append('  Порядок первого достижения двух сторон в этом архивном расчёте не сохранён.')
        lines.append('  Отдельные вероятности касания не подменяют вероятность «кто первым».')

    _section(lines, '5. ✅ ЦЕПОЧКА ПРОВЕРОК')
    availability = data.get('feature_availability')
    if availability:
        lines.append(f'  Наблюдения HMM: {availability["contiguous_available_rows"]} из '
                     f'{availability["source_rows"]}; прогрев и пропуски не заменяются нулями.')
    lines += [f'  MC: {data.get("mc_nsims", "нет данных")} траекторий с HMM/GARCH и скачками.',
              f'  Ансамбль: {forecast.get("trajectory_count", "нет данных")} траекторий; веса: '+
              ', '.join(f'{name} {weight:.3f}' for name,weight in bayes['weights'].items())+'.',
              f'  Основание весов: {bayes["weight_basis"]}; завершённых OOF-наблюдений: {bayes["oof_records"]}.',
              f'  PDE: {data["pde"]["solver"]}; масса у границ {data["pde"]["domain_boundary_mass"]:.3%}.',
              '  PDE — отдельная диффузионная проверка, не второй независимый голос MC.',
              '  Совпадение моделей не превращается в искусственную итоговую вероятность успеха.']

    _section(lines, '6. 🛑 СМЕНА СЦЕНАРИЯ — СТРУКТУРНАЯ ОТМЕНА')
    inv = data['invalidation']
    if inv.get('route_direction') in ('UP', 'DOWN'):
        lines += [f'  Маршрут: {inv["route_direction"]}; слом: {_relative(inv["level"], origin)}.',
                  f'  Основание: {inv["basis"]}.', '  Триггер: '+inv['trigger']]
    else:
        lines.append('  Для нейтрального сценария направленная отмена не задаётся.')

    _section(lines, '7. 🛡️ РИСК-МЕТРИКИ И АНОМАЛИИ')
    garch = data['garch']
    chaos = data['chaos']
    lines.append(f'  GARCH: {"оценён" if garch["converged"] else "запасная калибровка"}.')
    if garch.get('sigma2_last') is not None:
        lines.append(f'  Базовая условная волатильность GARCH: {100*sqrt(max(0, garch["sigma2_last"])):.3f}% за бар.')
    jump = data.get('mc', {}).get('jump_stats', {})
    if jump:
        lines.append(f'  Частота скачков в истории: {_prob(jump.get("lambda_jump"))} на бар; '
                     f'среднее лог-изменение скачка {_number(100*jump.get("mu_jump", 0), 3)}%.')
    lines += [f'  Chaos: показатель сжимаемости {_number(chaos.get("predictability"), 3)}; '
              f'фазовых аналогов {chaos.get("forecast", {}).get("n_analogs", 0)}.',
              f'  Диагностика хаоса: λ₁ {_number(chaos.get("lambda1"), 4)}; '
              f'D₂ {_number(chaos.get("D2"), 3)}; '
              f'T Lyapunov {_number(chaos.get("T_lyap_bars"), 1)} баров.',
              '  Эти показатели не являются проверенной вероятностью или гарантированным сроком предсказуемости.']
    manip = data.get('manipulation', {})
    if manip:
        lines.append(f'  Аномалии: score {_number(manip.get("manip_score"), 3)}; '
                     f'охота {_number(manip.get("hunt"), 2)}; '
                     f'объём {_number(manip.get("vol_anom"), 2)}; '
                     f'размах {_number(manip.get("spread_anom"), 2)}.')
    lines += ['  CVD по реальным сделкам отсутствует. Давление объёма — свечной показатель, не CVD.',
              '  Показатели аномалий — диагностика, не доказательство будущего движения.']
    for warning in data.get('warnings', []):
        lines.append(f'  ПРЕДУПРЕЖДЕНИЕ: {warning}')
    for warning in data.get('diagnostics', {}).get('warnings', []):
        lines.append(f'  ДИАГНОСТИКА: {warning}')

    _section(lines, '8. 📝 ВЕРДИКТ')
    lines.append(f'  Цена {_number(origin)}; сценарий {direction_ru}; горизонт {horizon} баров {tf}.')
    if nodes:
        lines.append(f'  Первый ориентир {_relative(nodes[0]["price"], origin)}; '
                     f'конечная точка {_relative(nodes[-1]["price"], origin)}.')
        lines.append('  📌 маршрут: '+_chain(nodes, origin))
        lines.append('  📌 вероятность последовательности: '+ ' | '.join(
            f'до шага {node["step"]}: {_prob(node.get("p_sequence"))}' for node in nodes))
        lines.append('  📌 сроки полного прохода: '+_timing(nodes[-1].get('sequence_touch_bars'), tf_hours)+'.')
    ladder = data.get('bayesian_route', [])
    lines.append('  📌 ключевые цели — сильные уровни до отмены сценария:')
    if not ladder:
        lines.append('    Сильных целей с вероятностью до отмены ≥50% за горизонт нет.')
    for node in ladder:
        lines.append(f'    {_relative(node["price"], origin)} [{node["source_tf"]}]: '
                     f'до отмены {_prob(node["p_before_invalidation"])}; '
                     f'без учёта отмены {_prob(node["p_touch"])}; '
                     f'{_timing(node.get("touch_time_bars"), tf_hours)}.')
    lines.append('  Цели — ориентиры уровня, не дополнительные принудительные шаги центральной кривой.')
    if inv.get('route_direction') in ('UP', 'DOWN'):
        lines.append(f'  📌 слом: {_relative(inv["level"], origin)} — после выполнения триггера пересчёт.')
    lines += ['  Сроки — бары и номинальные часы ТФ, без календарного учёта выходных и клиринга.',
              '  Маршрут — центральный сценарий, не гарантированный путь. Вероятности не равны доказанной точности.',
              f'  Время расчёта: {data["elapsed_sec"]:.2f} сек.']
    return '\n'.join(lines)


def present_saved_report(report):
    """Reformat compatible saved results WITHOUT altering forecasts or the DB."""
    import json
    row = dict(report)
    try:
        data = json.loads(row.get('report_json') or '{}')
        route = data.get('route') if isinstance(data, dict) else None
        if isinstance(route, dict) and route.get('kind') == 'ordered_central_price_route':
            row['report_text'] = format_report(data)
    except (ValueError, TypeError, KeyError, IndexError):
        # Earlier schemas keep their original historical text.
        pass
    return row
