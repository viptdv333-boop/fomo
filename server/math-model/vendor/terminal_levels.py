"""Terminal strong-level algorithm port, reference release 20c461b0.

Source: birza_digital/sections/s02_levels.py (level construction through
is_strong classification), core/utils.py and core/zigzag.py.
The construction, scoring and merger logic are preserved. Liquidity targets
and pivot display are deliberately not imported. No runtime terminal dependency.
"""
import math
import numpy as np

LEVEL_HISTORY_BARS = 0
LEVEL_VOLUME_WINDOW = 20
SLOM_FRACTAL_PERIOD = 7
FRACTAL_HISTORY_WINDOW = 0
LEVEL_ACHIEV_ATR_MULT = 1.2
CONFLUENCE_ATR_MULT = 0.35
LEVEL_MULTIMONTH_DAYS = 60
LEVEL_REACTION_BARS = 20
LEVEL_MAX_PER_SIDE = 5
LEVEL_CLUSTER_ATR_MULT = 0.5
LEVEL_MIN_VISITS = 3
BB_PERIOD = 20
BB_STD = 2.0
KC_PERIOD = 20
KC_ATR_PERIOD = 10
KC_MULT = 1.5

def calc_sma(data: np.ndarray, period: int) -> np.ndarray:
    """SMA — Simple Moving Average."""
    sma = np.full_like(data, np.nan, dtype=float)
    for i in range(period - 1, len(data)):
        sma[i] = np.mean(data[i - period + 1:i + 1])
    return sma

def calc_ema(data: np.ndarray, period: int) -> np.ndarray:
    """EMA — Exponential Moving Average."""
    ema = np.full_like(data, np.nan, dtype=float)
    if len(data) < period:
        return ema
    ema[period - 1] = np.mean(data[:period])
    mult = 2.0 / (period + 1)
    for i in range(period, len(data)):
        ema[i] = data[i] * mult + ema[i - 1] * (1 - mult)
    return ema

def calc_atr(high: np.ndarray, low: np.ndarray, close: np.ndarray,
             period: int = 14) -> np.ndarray:
    """ATR(period) — Average True Range."""
    if len(close) < period:
        return np.full(len(close), np.nan, dtype=float)
    tr = np.maximum(
        high[1:] - low[1:],
        np.maximum(
            np.abs(high[1:] - close[:-1]),
            np.abs(low[1:] - close[:-1])
        )
    )
    tr = np.concatenate([[high[0] - low[0]], tr])
    atr = np.full_like(tr, np.nan)
    atr[period - 1] = np.mean(tr[:period])
    for i in range(period, len(tr)):
        atr[i] = (atr[i - 1] * (period - 1) + tr[i]) / period
    return atr

def calc_vwap(high: np.ndarray, low: np.ndarray, close: np.ndarray,
              volume: np.ndarray, anchor_idx: int = 0) -> np.ndarray:
    """VWAP с якорем на баре anchor_idx (семейство C конфлюэнции, IV.1).

    Типичная цена (H+L+C)/3, взвешенная объёмом, накопительно от якоря.
    Якорь — начало текущей структурной ноги (раздел 1), а не календарная
    сессия: в v10 все окна привязаны к структуре, а не к фиксированным
    периодам. До якоря значения не определены (NaN).
    """
    n = len(close)
    out = np.full(n, np.nan)
    a = int(max(0, min(anchor_idx, n - 1)))
    tp = (high[a:] + low[a:] + close[a:]) / 3.0
    vol = volume[a:]
    cum_v = np.cumsum(vol)
    cum_pv = np.cumsum(tp * vol)
    out[a:] = np.where(cum_v > 0, cum_pv / np.where(cum_v > 0, cum_v, 1.0), np.nan)
    return out

def williams_fractal(high: np.ndarray, low: np.ndarray, period: int = 5
                     ) -> dict[str, list[dict]]:
    """Williams Fractal — фрактальные вершины и впадины.

    Окно — half = period // 2 баров с КАЖДОЙ стороны (period=7 → по 3,
    period=5 → по 2). Раньше докстринг обещал ±period — это была ошибка
    документации, код всегда брал half.

    Фрактал вверх: high[i] СТРОГО выше соседей слева и НЕ НИЖЕ соседей
    справа; впадина — зеркально. Строгое неравенство с ОБЕИХ сторон
    (как было) отсекало равные вершины целиком: на плато и на дабл-топе
    вплотную не появлялось НИ ОДНОГО фрактала, и канонический двойной
    уровень терялся. Правило 01.09.2026: строгий слева + нестрогий справа
    даёт РОВНО ОДНУ точку на плато (левую), а разнесённые равные вершины
    ловятся каждая — дальше их объединит зона уровня в s02.

    Возвращает {"up": [...], "down": [...]}.
    """
    n = len(high)
    half = period // 2
    up_fractals = []
    down_fractals = []

    for i in range(half, n - half):
        hi, lo = high[i], low[i]
        is_up = is_down = True
        for j in range(i - half, i + half + 1):
            if j == i:
                continue
            if j < i:                       # слева — строгое неравенство
                if high[j] >= hi:
                    is_up = False
                if low[j] <= lo:
                    is_down = False
            else:                           # справа — равенство допускается
                if high[j] > hi:
                    is_up = False
                if low[j] < lo:
                    is_down = False
        if is_up:
            up_fractals.append({"index": i, "price": float(hi)})
        if is_down:
            down_fractals.append({"index": i, "price": float(lo)})

    return {"up": up_fractals, "down": down_fractals}

def select_strongest_levels(levels, side, limit=LEVEL_MAX_PER_SIDE):
    """Rank one timeframe/side by existing strength, never by proximity.

    The confirmed class and power formula are unchanged. rank is the
    existing number of independent families; reaction and age only break
    ties. No synthetic liquidity/structure slots enter this selection.
    """
    def strength_key(level):
        age = level.get("last_touch_age_days")
        return (
            not bool(level.get("is_strong")),
            -float(level.get("power") or 0.0),
            -int(level.get("rank") or 0),
            -float(level.get("reaction_atr") or 0.0),
            float(age) if age is not None else math.inf,
            float(level["center"]),
        )

    return sorted((level for level in levels if level["side"] == side),
                  key=strength_key)[:max(0, int(limit))]

def _horizon_bars(tf_hours: float) -> float:
    """Окно, в барах, для МЕТКИ достижимости уровня.

    17.08.2026 (Босс: «никаких таблиц, коэффициентов, квантилей… движок
    должен считать, что есть»): было `HORIZON_HOURS_BY_TF[ТФ]` — таблица
    «ТФ → горизонт в часах», вторая в движке и противоречащая первой вдвое.
    Метка достижимости (`z`, `achievable`, `touch_prob_pct`) список уровней
    НЕ режет и никогда не резала — она идёт справкой в отчёт. Поэтому
    окно берётся не из таблицы, а из самих данных: 20 баров рабочего ТФ —
    это просто «ближайшее обозримое», единица нормировки для z.
    Уровни от этого числа не зависят: отбор идёт по силе (см. _select).
    """
    return 20.0

def _round_step(price: float) -> float:
    """Шаг круглых чисел по разрядности инструмента (~76→5, ~3.5→0.5)."""
    if price <= 0:
        return 1.0
    # Шаг = 1/10 порядка цены (2.67 → 0.1, 76 → 1, 2400 → 100).
    # Было mag/2 (для газа 0.5) — круглыми не считались ни 2.9, ни 3.0.
    mag = 10 ** math.floor(math.log10(price))
    return mag / 10

def _z_touch_curve(high, low, close, atr, h_bars: float,
                   max_samples: int = 600) -> dict | None:
    """ИЗМЕРЕННАЯ вероятность касания цели на z×ATR×√h за горизонт h баров.

    Регламент давал одну точку кривой (z 1.2 → ~23%), измеренную на золоте
    4H, — для других инструментов это чужая цифра. Меряем кривую по истории
    САМОГО файла тем же first-passage методом, что и сроки (s04): для
    каждого исторического бара ставим цели вверх и вниз на расстоянии
    z×ATR(бар)×√h и смотрим, коснулась ли их цена за следующие h баров.
    """
    n = len(close)
    h = int(round(h_bars))
    if h < 1 or n < h + 30:
        return None
    zs = [0.3, 0.6, 0.9, 1.2, 1.5, 2.0]
    sqrt_h = math.sqrt(h_bars)
    step = max(1, (n - h) // max_samples)
    trials = {z: [0, 0] for z in zs}   # [коснулись, всего]
    for i in range(0, n - h, step):
        a = float(atr[i]) if not np.isnan(atr[i]) else 0.0
        if a <= 0:
            continue
        entry = float(close[i])
        seg_hi = float(np.max(high[i + 1:i + 1 + h]))
        seg_lo = float(np.min(low[i + 1:i + 1 + h]))
        for z in zs:
            d = z * a * sqrt_h
            t = trials[z]
            t[1] += 2                          # вверх и вниз — два испытания
            t[0] += int(seg_hi >= entry + d) + int(seg_lo <= entry - d)
    out = {}
    for z in zs:
        touched, total = trials[z]
        if total >= 60:
            out[f"{z:.1f}"] = {"touch_pct": round(touched / total * 100, 1),
                               "samples": total}
    return out or None

def _touch_prob_base(curve: dict | None, z: float):
    """Сколько испытаний стоит за вероятностью касания (Босс 22.08.2026:
    «сила уровней в числах, достижимость и вероятность»).

    Кривая меряется по истории самого файла, и КАЖДЫЙ её узел уже несёт
    `samples` — только наружу это число не отдавалось, и вероятность
    печаталась голым процентом. Голый процент в статье запрещён (правило
    22.08 «число только с базой»), а источник сам его таким и давал.
    Берём базу БЛИЖАЙШЕГО узла: вероятность между узлами интерполируется,
    отдельной выборки у промежуточной z не существует."""
    if not curve:
        return None
    try:
        _z0 = min(curve, key=lambda k: abs(float(k) - z))
        return int((curve[_z0] or {}).get("samples") or 0) or None
    except Exception:
        return None

def _touch_prob_for_z(curve: dict | None, z: float):
    """Вероятность касания для конкретной z — линейная интерполяция кривой."""
    if not curve:
        return None
    pts = sorted((float(k), v["touch_pct"]) for k, v in curve.items())
    if z <= pts[0][0]:
        return pts[0][1]
    for (z0, p0), (z1, p1) in zip(pts, pts[1:]):
        if z <= z1:
            return round(p0 + (p1 - p0) * (z - z0) / (z1 - z0), 1)
    return pts[-1][1]

def build_terminal_levels(df, context: dict) -> dict:
    close = np.asarray(context["close"], dtype=float)
    high = np.asarray(context["high"], dtype=float)
    low = np.asarray(context["low"], dtype=float)
    open_ = np.asarray(context["open_"], dtype=float)
    volume = np.asarray(context["volume"], dtype=float)
    atr_last = float(context.get("atr_last") or 0.0)
    tf_hours = float(context.get("tf_hours") or 4.0)
    vp = context.get("vp") or {}
    fractals = context.get("fractals") or {"up": [], "down": []}
    current_price = float(close[-1])
    n = len(close)
    tick_size = float(context.get("tick_size") or 0.0)

    def _to_tick(price: float) -> float:
        if tick_size <= 0:
            return float(price)
        return round(round(float(price) / tick_size) * tick_size, 10)

    if atr_last <= 0:
        atr_last = current_price * 0.01

    # ═══════════════════════════════════════════════════════
    # 1. УРОВЕНЬ — ЭТО ЦЕНА ЭКСТРЕМУМА. БЕЗ ЗОН И БЕЗ СКЛЕЙКИ.
    # ═══════════════════════════════════════════════════════
    # Босс 14.08.2026 (ночь):
    #   · «не зоны должны быть, а уровни!», «никаких 0.25 атр и прочей
    #     хуйни, я сказал уровень и точка»;
    #   · «уровни на последних 500 барах строить»;
    #   · «не склеивать вообще» — каждый фрактал отдельный уровень;
    #   · «отбои и пробои уровней должны подкрепляться объемами»;
    #   · «делай 3 поддержки и 3 сопротивления, ключевых, самых значимых».
    #
    # Каждый фрактал входит ОТДЕЛЬНЫМ кандидатом; ниже близкие по цене
    # (допуск зоны LEVEL_CLUSTER_ATR_MULT=0.5×ATR, решение 01.09.2026)
    # склеиваются в ОДНУ область — канон Мёрфи «S/R это зона», а не линия.
    # Публикуется одна цена — сильнейшая точка зоны; ширина в выводе есть
    # только у гэпа и имбаланса. Сила — тесты зоны и реакция на объёме.
    # ГЛУБИНА (Босс 15.08.2026: «берем по всей истории»):
    # LEVEL_HISTORY_BARS = 0 → вся история; окно не возвращать — оно
    # режет сторону, в которую инструмент шёл (см. config).
    _hist = int(LEVEL_HISTORY_BARS) if LEVEL_HISTORY_BARS > 0 else n
    _from_idx = max(0, n - _hist)

    _atr_arr = context.get("atr")
    atr_series = (np.asarray(_atr_arr, dtype=float)
                  if _atr_arr is not None else np.full(n, atr_last))

    # СРЕДНИЙ ОБЪЁМ — СКОЛЬЗЯЩЕЕ ОКНО (Босс: «скользящее 20 баров»).
    # Сравниваем объём бара с режимом рынка НА ТОТ МОМЕНТ, а не со
    # средним за весь файл: иначе на затухающем рынке ни один отбой не
    # наберёт «выше среднего», а на разгоне наберут все подряд.
    _vol_ref = np.full(n, np.nan)
    for _i in range(n):
        _a = max(0, _i - LEVEL_VOLUME_WINDOW)
        if _i > _a:
            _vol_ref[_i] = float(np.mean(volume[_a:_i]))

    def _vol_ok(idx: int) -> bool:
        """Объём бара выше скользящего среднего — реакция подтверждена."""
        if idx < 0 or idx >= n:
            return False
        _r = _vol_ref[idx]
        if np.isnan(_r) or _r <= 0:
            return False
        return float(volume[idx]) > _r

    # Время баров — для охвата уровня в календарных днях (у сессионных
    # рядов бары × tf_hours/24 занижает дни в 1.6–3.7 раза).
    try:
        import pandas as _pd
        _times = (_pd.to_datetime(df["time"]).to_numpy()
                  if df is not None and "time" in getattr(df, "columns", []) else None)
        if _times is not None and len(_times) != n:
            _times = None
    except Exception:
        _times = None

    def _days_between(i0: int, i1: int) -> float:
        if _times is not None:
            return float((_times[i1] - _times[i0]) / np.timedelta64(1, "D"))
        return (i1 - i0) * tf_hours / 24.0

    def _zone_events(c: float, touch_idx) -> dict:
        """ВИЗИТЫ, ОТБОИ, ПРОБОИ И СМЕНА ПОЛЯРНОСТИ — по всем касаниям цены.

        Аудит 03.10.2026 (дефекты 1–3): отбои считались только по бару
        образования фрактала, поэтому `bounces ≤ 1`, `held` и
        `polarity_flip` не включались никогда, а охват `span` одиночного
        фрактала был 0 и «многолетний» тоже не срабатывал.

        ВИЗИТ — подход цены к уровню. Новый визит начинается не раньше,
        чем закончилось окно реакции предыдущего (LEVEL_REACTION_BARS
        баров): реакция визита меряется в этом окне, следующий подход —
        уже другой тест. Окно в барах, а не 14 календарных дней — на
        сессионных рядах календарь искажал разнесение. Визит засчитан,
        если хотя бы один бар касания прошёл на объёме выше среднего.

        РОЛЬ уровня в визите — по стороне подхода: цена пришла снизу —
        уровень работал сопротивлением, сверху — поддержкой. ОТБОЙ — ход
        от уровня не меньше 0.5 ATR того времени без закрытия за ним;
        ПРОБОЙ — закрытие за уровнем на объёме.

        СМЕНА ПОЛЯРНОСТИ (канон: пробитое сопротивление становится
        поддержкой) — уровень отбил в одной роли, затем был пробит и
        отбил уже в другой роли, и после этого не пробит. Простое «был и
        тем и другим за всю историю» не годится: на многолетнем ряде так
        выходит почти любой уровень внутри диапазона.

        ОХВАТ (для «многолетнего») — от первого до последнего ОТБОЯ:
        многомесячный уровень — тот, от которого рынок разворачивался
        месяцами, а не тот, через который часто ходил."""
        _t = [int(i) for i in touch_idx]
        visits, cur = [], None
        for i in _t:
            if cur is None or i >= cur[0] + LEVEL_REACTION_BARS:
                cur = [i, False]
                visits.append(cur)
            if _vol_ok(i):
                cur[1] = True
        out = {"visits": 0, "bounces": 0, "breaks": 0, "flip": False,
               "react": 0.0, "first": None, "last": None}
        react = []
        last_bounce_role, broken_since, flip = None, False, False
        for ti, vok in visits:
            if not vok:
                continue
            out["visits"] += 1
            _e = min(n, ti + LEVEL_REACTION_BARS)
            if _e - ti < 3:
                continue
            _prev_c = float(close[ti - 1]) if ti > 0 else float(open_[ti])
            if _prev_c == c:
                _prev_c = float(open_[ti])
            role = "res" if _prev_c < c else "sup"   # подход снизу — сопротивление
            _a = float(atr_series[ti]) if ti < len(atr_series) else atr_last
            if not np.isfinite(_a) or _a <= 0:
                _a = atr_last
            if role == "res":
                _mv = c - float(np.min(low[ti:_e]))
                _br = [j for j in range(ti, _e) if float(close[j]) > c]
            else:
                _mv = float(np.max(high[ti:_e])) - c
                _br = [j for j in range(ti, _e) if float(close[j]) < c]
            react.append(max(_mv, 0.0) / _a)
            if _br:
                if any(_vol_ok(j) for j in _br):
                    out["breaks"] += 1
                    broken_since = True
                    flip = False
            elif _mv >= 0.5 * _a:
                out["bounces"] += 1
                out["first"] = ti if out["first"] is None else out["first"]
                out["last"] = ti
                if (last_bounce_role is not None and role != last_bounce_role
                        and broken_since):
                    flip = True
                last_bounce_role, broken_since = role, False
        out["flip"] = flip
        out["react"] = float(np.mean(react)) if react else 0.0
        return out

    # Каждый фрактал — самостоятельный уровень: цена, бар, тип.
    all_clusters = []
    for _f in fractals.get("up", []):
        _i = int(_f.get("index", 0))
        if _i < _from_idx:
            continue
        all_clusters.append({"center": _to_tick(float(_f["price"])), "n_points": 1,
                             "first_idx": _i, "last_idx": _i,
                             "idxs": [_i], "types": ["high"], "flip": False})
    for _f in fractals.get("down", []):
        _i = int(_f.get("index", 0))
        if _i < _from_idx:
            continue
        all_clusters.append({"center": _to_tick(float(_f["price"])), "n_points": 1,
                             "first_idx": _i, "last_idx": _i,
                             "idxs": [_i], "types": ["low"], "flip": False})

    # ── Конфлюэнция: референсы семейств B (объём) и C (производные) ──
    conf_tol = CONFLUENCE_ATR_MULT * atr_last
    refs_b = []
    for k in ("POC", "VAH", "VAL"):
        v = vp.get(k)
        if isinstance(v, (int, float)) and v > 0:
            refs_b.append((float(v), k))
    refs_c = []
    if n >= BB_PERIOD:
        sma = calc_sma(close, BB_PERIOD)
        std = float(np.std(close[-BB_PERIOD:]))
        basis = float(sma[-1])
        refs_c += [(basis + BB_STD * std, "BB_up"), (basis, "BB_mid"),
                   (basis - BB_STD * std, "BB_low")]
    if n >= KC_PERIOD + KC_ATR_PERIOD:
        ema = calc_ema(close, KC_PERIOD)
        atr_kc = calc_atr(high, low, close, KC_ATR_PERIOD)
        if not np.isnan(ema[-1]) and not np.isnan(atr_kc[-1]):
            refs_c += [(float(ema[-1]) + KC_MULT * float(atr_kc[-1]), "KC_up"),
                       (float(ema[-1]) - KC_MULT * float(atr_kc[-1]), "KC_low")]
    # VWAP считается самостоятельно, якорь — начало текущей структурной
    # ноги из раздела 1 (не колонка CSV: её якорь зависит от настроек
    # пользователя, из-за чего один и тот же ряд давал разные уровни)
    vwap_anchor = int(context.get("local_trend_start_idx") or 0)
    vwap_arr = calc_vwap(high, low, close, volume, vwap_anchor)
    vwap_valid = vwap_arr[~np.isnan(vwap_arr)]
    if len(vwap_valid):
        refs_c.append((float(vwap_valid[-1]), "VWAP"))

    # ── Диапазон и последний свинг (тай-брейк V.3) из раздела 1 ──
    s1 = (context.get("sections_results") or {}).get(1, {}) or {}
    rng = s1.get("range") or {}
    range_bounds = [float(rng[k]) for k in ("upper", "lower")
                    if isinstance(rng.get(k), (int, float))]
    last_swing_prices = []
    seq = s1.get("structure_seq") or []
    if seq:
        last_swing_prices = [float(seq[-1]["price"])]
        if len(seq) >= 2:
            last_swing_prices.append(float(seq[-2]["price"]))

    # ── Достижимость: z = dist/(ATR×√горизонт_в_барах) ──
    h_bars = _horizon_bars(tf_hours)
    horizon_norm = atr_last * math.sqrt(h_bars)
    rstep = _round_step(current_price)

    # Кривая z ИЗМЕРЯЕТСЯ по истории файла (константа регламента ~23%
    # была замером на золоте 4H — чужой инструмент)
    z_curve = _z_touch_curve(high, low, close, atr_series, h_bars)

    levels_all = []
    for cl in all_clusters:
        c = cl["center"]
        dist = abs(c - current_price)
        if dist < 0.15 * atr_last:  # уровень в цене текущего бара — не публикуем
            continue
        z = round(dist / horizon_norm, 3) if horizon_norm > 0 else 99.0
        achievable = z <= LEVEL_ACHIEV_ATR_MULT
        touch_prob = _touch_prob_for_z(z_curve, z)
        # Совпадение с границей диапазона и последним свингом — по ЦЕНЕ:
        # и то и другое строится из тех же экстремумов, что и уровень,
        # поэтому допуск не нужен.
        is_range_b = any(abs(c - rb) < 1e-9 for rb in range_bounds)
        is_last_sw = any(abs(c - sp) < 1e-9 for sp in last_swing_prices)
        # круглые числа — только отметка совпадения
        nearest_round = round(c / rstep) * rstep
        round_mark = abs(c - nearest_round) < 1e-9
        # конфлюэнция: A есть всегда (кластер фракталов = структура)
        fam = {"A"}
        b_hits = [name for (v, name) in refs_b if abs(v - c) <= conf_tol]
        c_hits = [name for (v, name) in refs_c if abs(v - c) <= conf_tol]
        if b_hits:
            fam.add("B")
        if c_hits:
            fam.add("C")
        # ВОЗРАСТ уровня: сколько он работает и когда касался в последний
        # раз. Ключевая цель = многомесячный уровень (Босс 05.08.2026),
        # поэтому меряем реальный охват кластера по времени, а не число
        # касаний (ранжирование по касаниям Регламент запрещает).
        _age_days = round(_days_between(int(cl["first_idx"]), n - 1), 1)
        # ВРЕМЯ У ЦЕНЫ и ТЕСТЫ — считаются по ФАКТУ КАСАНИЯ ЦЕНЫ, а не
        # по индексам кластера (Босс 15.08.2026: «какой критерий в
        # каноническом ТА? все решения принимаются на основании
        # канонических правил ТА»).
        # Канон (Мёрфи, гл. 4, значимость зоны поддержки/сопротивления):
        # значимость задают СКОЛЬКО ВРЕМЕНИ рынок торговал у этой цены,
        # КАКОЙ ОБЪЁМ там прошёл и КАК ДАВНО это было; отдельно канон
        # добавляет ЧИСЛО ТЕСТОВ и СМЕНУ ПОЛЯРНОСТИ.
        # Раньше «время» не считалось вовсе, а «возвраты» брались по
        # индексам кластера — после снятия склейки (14.08) у уровня
        # ровно один индекс, и `visits` всегда выходил 1, то есть
        # различать уровни было нечем. Отсюда на газе 4ч «3 ближайших
        # сильных» выродились в три цены вплотную к текущей.
        # КАСАНИЕ — бар накрыл цену уровня диапазоном high-low. Это
        # точное сравнение по ЦЕНЕ, без допусков и ATR.
        _at_level = (low <= c) & (high >= c)
        _touch_idx = np.flatnonzero(_at_level)
        _time_at = int(_touch_idx.size)
        # ВИЗИТЫ, ОТБОИ И ПРОБОИ (на объёме), СМЕНА ПОЛЯРНОСТИ — по всем
        # подходам цены к уровню, а не по одному бару фрактала; см.
        # _zone_events. Величина отбоя меряется ATR того времени (Босс
        # 15.08.2026: прошлый ход нельзя мерить сегодняшней линейкой).
        _ev = _zone_events(c, _touch_idx)
        _visits, _bounces, _breaks = _ev["visits"], _ev["bounces"], _ev["breaks"]
        _react_avg = _ev["react"]
        _span_days = (round(_days_between(_ev["first"], _ev["last"]), 1)
                      if _ev["first"] is not None else 0.0)
        # Доля объёма, прошедшего ПО ЦЕНЕ уровня (бар накрыл её телом
        # диапазона high-low) — зоны для этого больше не нужно.
        _vol_share = (float(np.sum(volume[_at_level])) / float(np.sum(volume))
                      if float(np.sum(volume)) > 0 else 0.0)
        _flip = bool(_ev["flip"])
        levels_all.append({
            "reaction_atr": round(_react_avg, 2),
            "bounces": _bounces,
            "breaks": _breaks,
            "held": bool(_bounces >= 2 and _bounces > _breaks),
            "last_touch_age_days": round(
                _days_between(int(_touch_idx[-1]) if _touch_idx.size else int(cl["last_idx"]), n - 1), 1),
            "vol_share_pct": round(_vol_share * 100, 2),
            # ВРЕМЯ У ЦЕНЫ — первый фактор значимости по Мёрфи:
            # сколько баров накрыли цену уровня.
            "time_at_price": _time_at,
            # СЛУЖЕБНОЕ: бары, которые накрыли цену уровня. Нужно для
            # склейки соседних экстремумов в один уровень; из выдачи
            # удаляется сразу после склейки.
            "_touch_set": set(_touch_idx.tolist()),
            "polarity_flip": _flip,
            "span_days": _span_days,
            "age_days": _age_days,
            "visits": _visits,
            "is_multimonth": (_span_days >= LEVEL_MULTIMONTH_DAYS
                              and _bounces >= LEVEL_MIN_VISITS),
            "center": round(c, 4),
            # УРОВЕНЬ — ОДНА ЦЕНА. Поля zone_low/zone_high оставлены для
            # совместимости с читателями и равны цене уровня.
            "zone_low": round(c, 4),
            "zone_high": round(c, 4),
            "pct": round((c - current_price) / current_price * 100, 2),
            "dist_atr": round(dist / atr_last, 2),
            "z": z,
            "n_fractals": cl["n_points"],
            "achievable": bool(achievable),
            "touch_prob_pct": touch_prob,
            "touch_prob_base": _touch_prob_base(z_curve, z),
            "is_range_boundary": bool(is_range_b),
            "is_last_swing": bool(is_last_sw),
            "round_coincidence": round(nearest_round, 4) if round_mark else None,
            "families": sorted(fam),
            "triple_confluence": len(fam) >= 3,
            "confluence_detail": b_hits + c_hits,
            "side": "up" if c > current_price else "down",
        })

    # ── СИЛА = ЧИСЛО НЕЗАВИСИМЫХ СЕМЕЙСТВ (Босс 09.08.2026) ──
    # Балльная формула с ручными весами УДАЛЕНА: её же замер показал
    # Спирмен −0.125 с фактом отбоя (сильные держали хуже слабых).
    # Уровень силён СХОЖДЕНИЕМ независимых факторов: где сходятся
    # POC + круглое + многолетний + граница + полярность + фактическое
    # удержание — уровень силён самим фактом схождения, баллы не нужны.
    # Фибо и расчётные цели (волны/фигуры) добавляет route_engine —
    # они считаются после раздела 2; ключевой = итоговый ранг 3+.
    def _families(lvs):
        for lv in lvs:
            fams = ["структура"]
            if "B" in lv["families"]:
                fams.append("объём")
            if lv.get("round_coincidence"):
                fams.append("круглое значение")
            if lv.get("is_multimonth"):
                fams.append("многолетний")
            if lv.get("is_range_boundary"):
                fams.append("граница диапазона")
            if lv.get("polarity_flip"):
                fams.append("смена полярности")
            if lv.get("held"):
                fams.append("удержание (отбои>пробои)")
            lv["families_ru"] = fams
            lv["rank"] = len(fams)
            # совместимость со старыми читателями поля
            lv["strength"] = float(len(fams))

    _families(levels_all)

    # ═══════════════════════════════════════════════════════
    # 2. Публикуются ВСЕ уровни (Босс 08.08.2026). Окно достижимости
    #    z ≤ 1.2 больше НЕ режет список: тех.анализ обязан показать
    #    полную картину уровней по всей истории, а ATR ограничивает
    #    только МАРШРУТ (это делает route_engine). Флаг achievable
    #    остаётся меткой — он говорит, дойдёт ли туда цена за горизонт.
    # ═══════════════════════════════════════════════════════
    # ═══════════════════════════════════════════════════════
    # УРОВЕНЬ — ЭТО КОЛИЧЕСТВО КАСАНИЙ. БЕЗ ОКОН И БЕЗ ATR.
    # ═══════════════════════════════════════════════════════
    # СИЛА УРОВНЯ — ПО КАНОНУ ТЕХНИЧЕСКОГО АНАЛИЗА
    # ═══════════════════════════════════════════════════════
    # Босс 15.08.2026: «какой критерий в каноническом ТА? все решения
    # принимаются на основании канонических правил ТА».
    #
    # МЁРФИ, «Технический анализ финансовых рынков», гл. 4 — значимость
    # зоны поддержки/сопротивления задают ТРИ фактора:
    #   1) сколько ВРЕМЕНИ рынок торговал у этой цены;
    #   2) какой ОБЪЁМ там прошёл;
    #   3) как ДАВНО это было (чем свежее, тем значимее).
    # Отдельно канон называет ЧИСЛО ТЕСТОВ (сколько раз рынок подходил
    # и уровень удержал — тесты, разнесённые во времени) и СМЕНУ
    # ПОЛЯРНОСТИ (уровень работал и поддержкой, и сопротивлением —
    # сильнейшее подтверждение, что уровень настоящий).
    # Пробой на объёме вычитается: уровень НЕ УДЕРЖАЛ.
    #
    # В силу НЕ входят (возвращать нельзя): «величина отбоя в ATR»
    # (перевешивала всё и уводила топ-3 на +90…+163% от цены — поле
    # reaction_atr осталось справкой), «граница диапазона» (осталась
    # признаком в families_ru) и «последний свинг» (остался только
    # полем is_last_swing — в families_ru и в ранг он не входит).
    #
    # ПРИВЕДЕНИЕ К ОДНОЙ ШКАЛЕ (моё решение, на правку): время, объём и
    # тесты меряются в разных единицах (бары, доля объёма, штуки), и
    # складывать их напрямую нельзя — сложение отдало бы всё тому, у
    # кого единица крупнее. Каждый фактор делится на СВОЙ максимум по
    # файлу, то есть даёт голос от 0 до 1; смена полярности — голос 1.
    # Ни одного порога и ни одного ATR: делители берутся с графика.
    _max_age = max((float(lv.get("last_touch_age_days") or 0.0)
                    for lv in levels_all), default=0.0)
    _max_time = max((float(lv.get("time_at_price") or 0.0)
                     for lv in levels_all), default=0.0)
    _max_vol = max((float(lv.get("vol_share_pct") or 0.0)
                    for lv in levels_all), default=0.0)
    _max_visits = max((float(lv.get("visits") or 0.0)
                       for lv in levels_all), default=0.0)
    _max_breaks = max((float(lv.get("breaks") or 0.0)
                       for lv in levels_all), default=0.0)

    def _power(lv) -> float:
        # свежесть — МНОЖИТЕЛЬ (Мёрфи: чем позже рынок там торговал,
        # тем значимее уровень), 1.0 у самого свежего. Коэффициент 0.6
        # (правка 01.09.2026): самый старый уровень получает НЕ 0, а 0.4 —
        # старый по канону менее значим, но не обнуляется в ноль, иначе
        # исторически опорный уровень исчезал из силы полностью.
        _fresh = (1.0 - 0.6 * float(lv.get("last_touch_age_days") or 0.0) / _max_age
                  if _max_age > 0 else 1.0)
        _time = (float(lv.get("time_at_price") or 0.0) / _max_time
                 if _max_time > 0 else 0.0)
        _vol = (float(lv.get("vol_share_pct") or 0.0) / _max_vol
                if _max_vol > 0 else 0.0)
        _tests = (float(lv.get("visits") or 0.0) / _max_visits
                  if _max_visits > 0 else 0.0)
        _brk = (float(lv.get("breaks") or 0.0) / _max_breaks
                if _max_breaks > 0 else 0.0)
        return ((_time                                  # время у цены
                 + _vol                                 # объём у цены
                 + _tests                               # тесты во времени
                 + 1.0 * bool(lv.get("polarity_flip"))  # смена полярности
                 - _brk)                                # не удержал
                * _fresh)                               # как давно

    for lv in levels_all:
        lv["power"] = round(_power(lv), 3)

    # ═══════════════════════════════════════════════════════
    # ОБЛАСТЬ УРОВНЯ — ОДИН УРОВЕНЬ (канон Мёрфи: S/R это ЗОНА)
    # ═══════════════════════════════════════════════════════
    # Канон: поддержка/сопротивление — ОБЛАСТЬ, а не линия; соседние
    # экстремумы одной области — один и тот же уровень.
    #
    # ДВА ПРИЗНАКА ОДНОЙ ОБЛАСТИ (правка 01.09.2026 — вернули ценовой
    # допуск; прежнее «только общие бары, без ATR» дробило зону):
    #   1) экстремумы касались ОДНИХ И ТЕХ ЖЕ баров (>50% общих) — один
    #      бар накрыл обе цены, это был один тест;
    #   2) цены в пределах ЗОНЫ LEVEL_CLUSTER_ATR_MULT=0.5×ATR, даже если
    #      их били РАЗНЫЕ бары в разное время. Без п.2 близкие хвосты,
    #      разнесённые по времени (2.676 в январе, 2.681 в июне),
    #      оставались разными уровнями, каждый по отдельности не набирал
    #      визитов — каноническая зона распадалась на «три цены вплотную».
    #
    # ПОСЛЕ СКЛЕЙКИ бары касания ОБЪЕДИНЯЮТСЯ, и «сколько рынок тестировал
    # зону» (визиты, время у цены, свежесть, а за ними сила) считается по
    # всей области, а не по одной точке. Публикуется ОДНА цена — сильнейшая
    # точка зоны (хост выбран по силе); зон в выводе не появляется.
    _zone_tol = LEVEL_CLUSTER_ATR_MULT * atr_last
    _merged: list[dict] = []
    for lv in sorted(levels_all, key=lambda x: -float(x.get("power") or 0.0)):
        _ts = lv.get("_touch_set") or set()
        _host = None
        for _k in _merged:
            if _k["side"] != lv["side"]:
                continue
            _ks = _k.get("_touch_set") or set()
            _base = min(len(_ts), len(_ks))
            _same_bars = bool(_base and len(_ts & _ks) * 2 > _base)
            _same_price = abs(lv["center"] - _k["center"]) <= _zone_tol
            if _same_bars or _same_price:
                _host = _k
                break
        if _host is None:
            lv["merged_points"] = 1
            _merged.append(lv)
        else:
            # Область уже представлена более сильной точкой. Копим её
            # экстремумы и ОБЪЕДИНЯЕМ бары касания — по ним ниже
            # пересчитаем визиты/время/свежесть для всей зоны.
            _host["merged_points"] = int(_host.get("merged_points") or 1) + 1
            _host["_touch_set"] = _ks | _ts

    # ── Пересчёт по объединённым касаниям зоны ────────────────────────
    # Визиты, отбои, пробои, смена полярности и охват считаются заново
    # по всем барам касания области (цена — хост, сильнейшая точка).
    for lv in _merged:
        lv["n_fractals"] = int(lv.get("merged_points") or 1)
        _u = sorted(lv.get("_touch_set") or set())
        if _u and int(lv.get("merged_points") or 1) > 1:
            lv["time_at_price"] = len(_u)
            lv["last_touch_age_days"] = round(_days_between(_u[-1], n - 1), 1)
            _ev = _zone_events(float(lv["center"]), _u)
            lv["visits"], lv["bounces"], lv["breaks"] = (
                _ev["visits"], _ev["bounces"], _ev["breaks"])
            lv["held"] = bool(_ev["bounces"] >= 2 and _ev["bounces"] > _ev["breaks"])
            lv["polarity_flip"] = bool(_ev["flip"])
            lv["reaction_atr"] = round(_ev["react"], 2)
            lv["span_days"] = (round(_days_between(_ev["first"], _ev["last"]), 1)
                               if _ev["first"] is not None else 0.0)
            lv["is_multimonth"] = (lv["span_days"] >= LEVEL_MULTIMONTH_DAYS
                                   and _ev["bounces"] >= LEVEL_MIN_VISITS)
        lv.pop("_touch_set", None)
    _families(_merged)
    levels_all = _merged

    # СИЛА ПЕРЕСЧИТЫВАЕТСЯ на зонах: у хоста после склейки другие визиты,
    # время у цены и свежесть — нормируем заново по объединённому набору.
    _max_age = max((float(lv.get("last_touch_age_days") or 0.0)
                    for lv in levels_all), default=0.0)
    _max_time = max((float(lv.get("time_at_price") or 0.0)
                     for lv in levels_all), default=0.0)
    _max_vol = max((float(lv.get("vol_share_pct") or 0.0)
                    for lv in levels_all), default=0.0)
    _max_visits = max((float(lv.get("visits") or 0.0)
                       for lv in levels_all), default=0.0)
    _max_breaks = max((float(lv.get("breaks") or 0.0)
                       for lv in levels_all), default=0.0)
    for lv in levels_all:
        lv["power"] = round(_power(lv), 3)

    # ── КЛЮЧЕВОЙ / ВТОРОСТЕПЕННЫЙ (канон ТА) ──────────────────────────
    # Босс 15.08.2026: «все решения принимаются на основании канонических
    # правил ТА». Канон: две точки задают линию, ПОВТОРНЫЙ ТЕСТ её
    # подтверждает — уровень становится значимым, когда рынок проверил
    # его НЕ ОДИН РАЗ и он устоял. Плюс два самостоятельных основания:
    # смена полярности (работал и поддержкой, и сопротивлением) и
    # совпадение с объёмным профилем (POC/VAH/VAL — уровень сам по себе).
    #
    # Порог считается по ВИЗИТАМ: `visits >= 2 и visits > breaks`.
    # Ослаблять нельзя — при пороге в один подход сильным выходил почти
    # каждый фрактал и отбор не отбирал ничего. Граница диапазона —
    # признак в families_ru, в основание силы не входит.
    # ТЕРМИНОЛОГИЯ (Босс 17.08.2026: «уровни это цены, которые идут в
    # узлы… ключевой уровень такого термина нет»). У уровня есть СИЛА,
    # а не класс: ключевыми и второстепенными бывают ЦЕЛИ (они же узлы,
    # они же шаги маршрута). Поле называлось `is_key_level` и путало два
    # разных понятия — переименовано в `is_strong`; класс цели считает
    # route_engine по природе создателя (сильный уровень и объёмный
    # профиль → ключевая; фибо, цели волн и паттернов, гэпы, имбалансы,
    # зоны ликвидности и сбора стопов → второстепенная).
    for lv in levels_all:
        lv["is_strong"] = bool(
            ((lv.get("visits") or 0) >= 2
             and (lv.get("visits") or 0) > (lv.get("breaks") or 0))
            or lv.get("polarity_flip")
            or "B" in (lv.get("families") or []))
        # старое имя оставлено на один релиз: боевая копия движка
        # переносится отдельно, и читатели поля не должны падать
        lv["is_key_level"] = lv["is_strong"]
    return levels_all
