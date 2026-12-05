"""
Математическая модель v3.1 — Invalidation (уровень слома).

ИЗМЕНЕНИЕ от v3.0 / Patch v3.0.1:

Раньше (Patch v3.0.1) slom = крайняя точка маршрута в направлении первого шага.
Проблема: на коротких маршрутах (1-2 шага) slom оказывался в 0.16% от S0 —
любое колебание ATR в обратную сторону отменяло сценарий.

Новое (v3.1):
  Slom = противоположная граница HMM-коридора ± 1×ATR запас.

  Маршрут UP (или reconciled direction UP)  → slom = corridor.lower − 1×ATR
  Маршрут DOWN                              → slom = corridor.upper + 1×ATR

  Запас 1×ATR — буфер на шумовые колебания. Корридор HMM учитывает σ_eff
  накопленно по шагам, поэтому slom — реальная граница сценария.

Триггер: закрытие 2 баров за уровнем + ход ≥0.5×ATR (увеличено с 0.2×ATR
для меньшей чувствительности к шуму).
"""


def compute_invalidation(route: list[dict], S0: float,
                         levels: list[dict] = None,
                         atr_last: float = 0.0,
                         hmm_corridor: dict = None,
                         direction_override: str = None,
                         high=None, low=None) -> dict:
    """Slom по СТРУКТУРНОМУ свингу (последний swing low/high против сделки).

    Args:
        route: маршрут (для определения direction если нет override)
        S0: текущая цена
        levels: список уровней (для именования slom)
        atr_last: ATR (для запаса и текста триггера)
        hmm_corridor: dict {"lower", "upper"} из HMM
        direction_override: "UP" / "DOWN" — если задан, использовать вместо
                            определения по route (например, reconciled direction)

    Returns:
        {
            level, level_name, distance_pct,
            route_direction, invalidation_direction,
            trigger, basis,
            spec_version: "v3.1"
        }
    """
    if atr_last <= 0:
        atr_last = max(S0 * 0.01, 1e-6)

    # Определяем направление
    if direction_override:
        ovr = direction_override.upper()
        if ovr in ("BULL", "UP"):
            direction = "UP"
        elif ovr in ("BEAR", "DOWN"):
            direction = "DOWN"
        else:
            direction = "FLAT"
    elif route:
        first = route[0]
        if first["price"] > S0:
            direction = "UP"
        elif first["price"] < S0:
            direction = "DOWN"
        else:
            direction = "FLAT"
    else:
        return _empty(S0)

    if direction == "FLAT":
        return _empty(S0)

    # СТРУКТУРНЫЙ слом (23.06.2026, «слом там где структурно слом»):
    #   UP   → последний значимый swing LOW; пробой ниже = структура вверх сломана
    #   DOWN → последний значимый swing HIGH; пробой выше = структура вниз сломана
    buffer = 0.5 * atr_last  # запас за структурным экстремумом
    slom_price = None
    lower = upper = None
    basis = "structural_swing"
    if high is not None and low is not None and len(low) > 8:
        import numpy as _np
        lo = _np.asarray(low, dtype=float)
        hi = _np.asarray(high, dtype=float)
        n = len(lo)
        w = 3  # полуокно свинга
        if direction == "UP":
            for i in range(n - w - 1, w - 1, -1):
                if lo[i] == lo[i - w:i + w + 1].min() and lo[i] < S0:
                    slom_price = float(lo[i]) - buffer
                    break
            slom_dir = "DOWN"
        else:
            for i in range(n - w - 1, w - 1, -1):
                if hi[i] == hi[i - w:i + w + 1].max() and hi[i] > S0:
                    slom_price = float(hi[i]) + buffer
                    break
            slom_dir = "UP"

    if slom_price is None:
        # Fallback: граница HMM-коридора ± 1×ATR (если структурный свинг не найден)
        if hmm_corridor and "lower" in hmm_corridor and "upper" in hmm_corridor:
            lower = float(hmm_corridor["lower"])
            upper = float(hmm_corridor["upper"])
            basis = "hmm_corridor (fallback)"
        else:
            lower = S0 - 2 * atr_last
            upper = S0 + 2 * atr_last
            basis = "fallback ±2×ATR"
        if direction == "UP":
            slom_price = lower - atr_last
            slom_dir = "DOWN"
        else:
            slom_price = upper + atr_last
            slom_dir = "UP"

    # Найдём ближайший уровень с этой ценой (для имени)
    level_name = ""
    if levels:
        nearest = min(levels, key=lambda L: abs(L.get("price", S0) - slom_price))
        if nearest and abs(nearest.get("price", S0) - slom_price) <= atr_last:
            level_name = nearest.get("name", "")

    distance_pct = (slom_price - S0) / S0 * 100 if S0 > 0 else 0.0

    return {
        "level": float(slom_price),
        "level_name": level_name,
        "distance_pct": float(distance_pct),
        "route_direction": direction,
        "invalidation_direction": slom_dir,
        "trigger": (f"Закрытие 2 баров за уровнем + ход ≥0.5×ATR "
                    f"({0.5 * atr_last:.4f}) → сценарий отменён, пересчёт"),
        "basis": basis,
        "corridor_used": ({"lower": lower, "upper": upper}
                          if lower is not None else None),
        "buffer_atr": 0.5,
        "spec_version": "v3.0-structural",
    }


def _empty(S0: float) -> dict:
    return {
        "level": float(S0),
        "level_name": "",
        "distance_pct": 0.0,
        "route_direction": "N/A",
        "invalidation_direction": "N/A",
        "trigger": "Маршрут пуст",
        "basis": "empty",
        "corridor_used": None,
        "buffer_atr": 0.0,
        "spec_version": "v3.1",
    }
