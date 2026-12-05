"""Состояние рыночной структуры (аудит 03.10.2026, этап 3).

Детерминированный разбор того, что живой аналитик смотрит первым:
  · локальные свинги (фрактал SLOM_FRACTAL_PERIOD) и события слома —
    BOS (продолжение) и CHoCH (смена характера) с подтверждением
    ЗАКРЫТИЕМ за свингом, с относительным объёмом бара слома (RVOL);
  · активная нога — от свинга, с которого начался последний слом, до
    текущего экстремума; положение цены в ней: премия / дисконт;
  · нетронутые свинги — хаи/лои, которые рынок с тех пор не прошёл
    (там лежит ликвидность стопов);
  · баланс — участок, где N баров перекрываются и ширина в нижних 30%
    истории; затем состояние: внутри / пробой / принятие (два закрытия за
    границей и удержанный ретест) / ложный пробой (возврат внутрь);
  · старший контекст — то же по ресемплу в D (для ТФ < суток) или W.

Модуль ничего не решает за маршрут: он отдаёт состояние, а правила
стороны и отбор уровней читают его (route_engine, раздел 2).
"""
from __future__ import annotations

import numpy as np

BALANCE_BARS = 20          # окно баланса — тот же горизонт 20 баров
BALANCE_QUANTILE = 30      # ширина в нижних 30% истории
BALANCE_RECENT = 4         # баланс не старше 4 окон — иначе не про сейчас
RVOL_WINDOW = 20


def swings(high, low, k: int) -> list[dict]:
    """Подтверждённые свинги: экстремум в окне ±k баров. Подтверждается на
    баре idx + k (до этого фрактал ещё может перерисоваться)."""
    n = len(high)
    out = []
    for i in range(k, n - k):
        w_h = high[i - k:i + k + 1]
        w_l = low[i - k:i + k + 1]
        if high[i] == np.max(w_h):
            out.append({"idx": i, "price": float(high[i]), "type": "H", "confirm": i + k})
        if low[i] == np.min(w_l):
            out.append({"idx": i, "price": float(low[i]), "type": "L", "confirm": i + k})
    out.sort(key=lambda s: (s["confirm"], s["idx"]))
    return out


def _rvol(volume, t: int) -> float | None:
    a = max(0, t - RVOL_WINDOW)
    if t - a < 5:
        return None
    ref = float(np.mean(volume[a:t]))
    return round(float(volume[t]) / ref, 2) if ref > 0 else None


def market_structure(high, low, close, volume, k: int = 3) -> dict:
    """Сломы, активная нога, премия/дисконт, нетронутые свинги."""
    high = np.asarray(high, dtype=float)
    low = np.asarray(low, dtype=float)
    close = np.asarray(close, dtype=float)
    volume = np.asarray(volume, dtype=float)
    n = len(close)
    sw = swings(high, low, k)
    events = []
    bias = None
    last_h = last_l = None          # последний подтверждённый, ещё не пробитый
    j = 0
    for t in range(n):
        while j < len(sw) and sw[j]["confirm"] <= t:
            s = sw[j]
            if s["type"] == "H":
                last_h = dict(s)
            else:
                last_l = dict(s)
            j += 1
        if last_h is not None and close[t] > last_h["price"]:
            kind = "CHoCH" if bias == "down" else "BOS"
            events.append({"idx": t, "side": "up", "kind": kind,
                           "level": round(last_h["price"], 6), "swing_idx": last_h["idx"],
                           "rvol": _rvol(volume, t)})
            bias, last_h = "up", None
        elif last_l is not None and close[t] < last_l["price"]:
            kind = "CHoCH" if bias == "up" else "BOS"
            events.append({"idx": t, "side": "down", "kind": kind,
                           "level": round(last_l["price"], 6), "swing_idx": last_l["idx"],
                           "rvol": _rvol(volume, t)})
            bias, last_l = "down", None

    leg = None
    if events:
        e = events[-1]
        if e["side"] == "up":
            # нога — от минимума перед сломом до текущего максимума
            a = max(0, min(e["swing_idx"], e["idx"]))
            lo_i = a + int(np.argmin(low[a:e["idx"] + 1]))
            hi_i = lo_i + int(np.argmax(high[lo_i:]))
            leg = {"from": float(low[lo_i]), "to": float(high[hi_i]),
                   "from_idx": lo_i, "to_idx": hi_i, "side": "up"}
        else:
            a = max(0, min(e["swing_idx"], e["idx"]))
            hi_i = a + int(np.argmax(high[a:e["idx"] + 1]))
            lo_i = hi_i + int(np.argmin(low[hi_i:]))
            leg = {"from": float(high[hi_i]), "to": float(low[lo_i]),
                   "from_idx": hi_i, "to_idx": lo_i, "side": "down"}
    pos = zone = None
    if leg and abs(leg["to"] - leg["from"]) > 0:
        lo_p, hi_p = min(leg["from"], leg["to"]), max(leg["from"], leg["to"])
        pos = round((close[-1] - lo_p) / (hi_p - lo_p), 3)
        zone = "премия" if pos > 0.5 else "дисконт"

    # нетронутые свинги: после свинга рынок его не прошёл
    untouched_h, untouched_l = [], []
    if n:
        fut_max = np.maximum.accumulate(high[::-1])[::-1]   # max(high[i:])
        fut_min = np.minimum.accumulate(low[::-1])[::-1]
        for s in sw:
            i = s["idx"]
            if i + 1 >= n:
                continue
            if s["type"] == "H" and fut_max[i + 1] < s["price"]:
                untouched_h.append({"price": s["price"], "idx": i})
            elif s["type"] == "L" and fut_min[i + 1] > s["price"]:
                untouched_l.append({"price": s["price"], "idx": i})
    return {
        "bias": bias,
        "last_event": events[-1] if events else None,
        "events": events[-5:],
        "active_leg": ({**{k2: (round(v, 6) if isinstance(v, float) else v)
                          for k2, v in leg.items()}} if leg else None),
        "leg_position": pos,
        "leg_zone": zone,
        "untouched_highs": sorted(untouched_h, key=lambda s: s["price"])[:8],
        "untouched_lows": sorted(untouched_l, key=lambda s: -s["price"])[:8],
        "fractal_k": k,
    }


def balance_state(high, low, close, n_win: int = BALANCE_BARS) -> dict | None:
    """Последний баланс и что с ним сейчас: внутри / пробой / принятие /
    ложный пробой. None — недавнего баланса нет."""
    high = np.asarray(high, dtype=float)
    low = np.asarray(low, dtype=float)
    close = np.asarray(close, dtype=float)
    n = len(close)
    if n < n_win * 4:
        return None
    width = np.full(n, np.nan)
    for i in range(n_win - 1, n):
        a = i - n_win + 1
        c = close[i]
        if c > 0:
            width[i] = (np.max(high[a:i + 1]) - np.min(low[a:i + 1])) / c
    hist = width[~np.isnan(width)][-2000:]
    if len(hist) < 50:
        return None
    thr = float(np.percentile(hist, BALANCE_QUANTILE))
    j = None
    for i in range(n - 1, max(n_win - 2, n - 1 - BALANCE_RECENT * n_win), -1):
        if not np.isnan(width[i]) and width[i] <= thr:
            j = i
            break
    if j is None:
        return None
    # Границы — по НАЧАЛУ серии узких окон: последнее узкое окно может уже
    # включать бар пробоя (небольшой пробой не раздвигает ширину выше
    # порога), и коробка его «проглатывала».
    while j - 1 >= n_win - 1 and not np.isnan(width[j - 1]) and width[j - 1] <= thr:
        j -= 1
    a = j - n_win + 1
    lo, hi = float(np.min(low[a:j + 1])), float(np.max(high[a:j + 1]))
    e = j
    while e + 1 < n and lo <= close[e + 1] <= hi:
        e += 1
    out = {"lo": round(lo, 6), "hi": round(hi, 6), "start_idx": a, "end_idx": e,
           "width_pct": round((hi - lo) / close[-1] * 100, 2), "side": None,
           "breakout_idx": None, "state": "внутри"}
    if e == n - 1:
        return out
    b = e + 1
    side = "up" if close[b] > hi else "down"
    out["side"], out["breakout_idx"] = side, b
    after = close[b:]
    beyond = (after > hi) if side == "up" else (after < lo)
    if not np.all(beyond):
        out["state"] = "ложный пробой"
        return out
    if len(after) >= 2:
        # ретест: бар после пробоя коснулся границы, закрытие осталось за ней
        seg_l, seg_h = low[b + 1:], high[b + 1:]
        retest = (np.any(seg_l <= hi) if side == "up" else np.any(seg_h >= lo))
        out["state"] = "принятие" if retest else "пробой"
        out["retest"] = bool(retest)
    else:
        out["state"] = "пробой"
    return out


def senior_context(times, open_, high, low, close, volume, tf_hours: float, k: int = 3):
    """Структура старшего ТФ по ресемплу того же файла: D для ТФ < суток,
    W для дневки и выше. None — времени нет или баров мало."""
    if times is None:
        return None
    try:
        import pandas as pd
        tt = pd.to_datetime(pd.Series(times))
        if getattr(tt.dt, "tz", None) is not None:
            tt = tt.dt.tz_localize(None)
        df = pd.DataFrame({"t": tt.to_numpy(), "o": open_, "h": high,
                           "l": low, "c": close, "v": volume})
        rule = "D" if tf_hours < 24 else "W"
        key = df["t"].dt.normalize() if rule == "D" else df["t"].dt.to_period("W").dt.start_time
        g = df.groupby(key, sort=True).agg(o=("o", "first"), h=("h", "max"),
                                            l=("l", "min"), c=("c", "last"), v=("v", "sum"))
        if len(g) < 30:
            return None
        ms = market_structure(g["h"].to_numpy(), g["l"].to_numpy(), g["c"].to_numpy(),
                              g["v"].to_numpy(), k=k)
        return {"tf": "1D" if rule == "D" else "1W", "bias": ms["bias"],
                "last_event": ms["last_event"], "leg_zone": ms["leg_zone"],
                "leg_position": ms["leg_position"],
                "untouched_highs": ms["untouched_highs"][:4],
                "untouched_lows": ms["untouched_lows"][:4],
                "prev_high": float(g["h"].iloc[-2]), "prev_low": float(g["l"].iloc[-2])}
    except Exception:
        return None


def analyze(times, open_, high, low, close, volume, tf_hours: float, k: int = 3) -> dict:
    """Всё состояние структуры одним словарём (кладётся в раздел 1)."""
    ms = market_structure(high, low, close, volume, k=k)
    ms["balance"] = balance_state(high, low, close)
    ms["n_bars"] = int(len(close))
    ms["senior"] = senior_context(times, open_, high, low, close, volume, tf_hours, k=k)
    return ms
