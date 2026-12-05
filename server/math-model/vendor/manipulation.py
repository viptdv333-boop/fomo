"""
Математическая модель v3.2 — Блок 5: Детекция манипуляции.

ИЗМЕНЕНИЕ от v2.6.3: добавлен 4-точка чек-лист по спеке v8 Дополнение
(Правило 2), которое использует CVD-divergence, oscillator overheat,
liquidity ahead, institutional behind — куда более сильные признаки чем
hunt/vol_anom/spread/pressure.

Совмещение: оставляем старые heuristics (hunt, vol_anom, spread, pressure)
для совместимости + сохранения low-noise сигнала. Новые проверки v3.2
дают дополнительный manip_score_v8.

Финальный manip_score = max(old_score, new_v8_score).
"""
import numpy as np

from config import MANIP_VOL_ANOM_THRESHOLD, MANIP_WEIGHTS


# ════════════════════════════════════════════════════════════════════════════
#   LEGACY heuristics (v2.6.3)
# ════════════════════════════════════════════════════════════════════════════


def detect_hunt(high: np.ndarray, low: np.ndarray, close: np.ndarray,
                levels: list[float] = None, window: int = 10) -> float:
    """Stop-hunt (ТЗ v3.0 §5.1): за последние `window` (=10) свечей цена
    ПРОБИЛА уровень L и ВЕРНУЛАСЬ обратно → hunt_score += 1 за каждый уровень.

    Возврат: min(1.0, hunt_count/3) — нормировка count в [0,1] для веса 0.4.
    """
    n = len(close)
    if n < window + 1 or not levels:
        return 0.0

    w_hi = float(np.max(high[-window:]))
    w_lo = float(np.min(low[-window:]))
    last = float(close[-1])
    hunt_count = 0
    for L in levels:
        if L is None or L <= 0:
            continue
        # Пробой вверх и возврат под уровень: окно задело L сверху, но закрытие ниже.
        pierced_up = w_hi > L and last < L
        # Пробой вниз и возврат над уровень.
        pierced_dn = w_lo < L and last > L
        if pierced_up or pierced_dn:
            hunt_count += 1
    return min(1.0, hunt_count / 3.0)


def detect_vol_anomaly(volume: np.ndarray, ma_window: int = 50) -> float:
    """Аномалия объёма (ТЗ v3.0 §5.2): Volume/Volume_MA > 2.0 на ПОСЛЕДНИХ
    3 свечах → 1, иначе 0. Бинарный флаг."""
    n = len(volume)
    if n < ma_window + 3:
        return 0.0
    for i in range(n - 3, n):
        avg = np.mean(volume[i - ma_window:i])
        if avg > 0 and volume[i] > MANIP_VOL_ANOM_THRESHOLD * avg:
            return 1.0
    return 0.0


def detect_spread_anomaly(high: np.ndarray, low: np.ndarray,
                          atr: np.ndarray, window: int = 5) -> float:
    """Аномалия спреда (ТЗ v3.0 §5.3): spread_norm = (high−low)/ATR за
    последние 5 свечей; если хоть одна > 2.5 → 1, иначе 0. Бинарный флаг.
    (Раньше код искал УЗКИЙ спред — инверсия, баг; откатано к ТЗ.)"""
    n = len(high)
    if n < window:
        return 0.0
    for i in range(n - window, n):
        atr_val = atr[i] if (i < len(atr) and not np.isnan(atr[i])) else 0.0
        if atr_val < 1e-10:
            continue
        spread_norm = (high[i] - low[i]) / atr_val
        if spread_norm > 2.5:
            return 1.0
    return 0.0


def compute_pressure(close: np.ndarray, window: int = 20) -> float:
    """Давление (ТЗ v3.0 §5.4): pressure = (P75 − close) / (P75 − P25) за
    последние 20 свечей. ~0.5 нейтрально; отклонение = давление сторон.
    (Раньше считался bull-volume — другая формула, баг; откатано к ТЗ.)"""
    n = len(close)
    if n < window:
        return 0.5
    window_close = close[-window:]
    p75 = float(np.percentile(window_close, 75))
    p25 = float(np.percentile(window_close, 25))
    denom = p75 - p25
    if denom < 1e-10:
        return 0.5
    return float((p75 - close[-1]) / denom)


# ════════════════════════════════════════════════════════════════════════════
#   V3.2: 4-точка чек-лист (спека v8 Дополнение Правило 2)
# ════════════════════════════════════════════════════════════════════════════


def _cvd_close_series(df) -> np.ndarray:
    """Получить CVD из CSV если есть, иначе аппроксимация по signed volume."""
    if df is None:
        return None
    if "CVD (Close)" in df.columns:
        import pandas as pd
        cvd = pd.to_numeric(df["CVD (Close)"], errors="coerce").values
        if not np.all(np.isnan(cvd)):
            return cvd
    # Аппроксимация: signed volume по знаку close-open
    o = df["open"].values.astype(float)
    c = df["close"].values.astype(float)
    v = df["volume"].values.astype(float)
    signed_vol = np.where(c > o, v, np.where(c < o, -v, 0))
    return np.cumsum(signed_vol)


def check_cvd_divergence(close: np.ndarray, df, lookback: int = 20) -> dict:
    """Точка 1: дивергенция CVD vs цена за lookback баров.

    Цена растёт + CVD падает → bearish div (манипулятивный рост).
    Цена падает + CVD растёт → bullish div (манипулятивное падение).
    """
    n = len(close)
    if n < lookback + 1:
        return {"triggered": False, "reason": "недостаточно баров"}
    cvd = _cvd_close_series(df)
    if cvd is None or len(cvd) != n:
        return {"triggered": False, "reason": "CVD недоступен"}

    price_change = close[-1] - close[-lookback]
    cvd_change = cvd[-1] - cvd[-lookback]
    # Нормализуем: знаки противоположны → divergence
    price_dir = np.sign(price_change)
    cvd_dir = np.sign(cvd_change)
    triggered = bool(price_dir != 0 and cvd_dir != 0 and price_dir != cvd_dir)
    return {
        "triggered": triggered,
        "price_change": float(price_change),
        "cvd_change": float(cvd_change),
        "reason": "цена и CVD расходятся" if triggered else "цена и CVD синхронны",
    }


def check_oscillator_overheat(df) -> dict:
    """Точка 2: перегрев осцилляторов БЕЗ экстремума RSI.

    Stoch > 80 / < 20 ИЛИ MFI > 75 / < 25,
    при этом RSI в нейтральной зоне 30-70.
    """
    if df is None:
        return {"triggered": False, "reason": "df недоступен"}
    import pandas as pd

    def _last(col):
        if col not in df.columns:
            return None
        v = pd.to_numeric(df[col], errors="coerce")
        if v.notna().any():
            return float(v.iloc[-1])
        return None

    rsi = _last("RSI")
    stoch_k = _last("%K")
    mfi = _last("MF") or _last("MFI")

    if rsi is None:
        return {"triggered": False, "reason": "RSI недоступен"}

    rsi_neutral = 30 <= rsi <= 70
    stoch_extreme = stoch_k is not None and (stoch_k > 80 or stoch_k < 20)
    mfi_extreme = mfi is not None and (mfi > 75 or mfi < 25)
    triggered = rsi_neutral and (stoch_extreme or mfi_extreme)
    return {
        "triggered": bool(triggered),
        "rsi": rsi,
        "stoch_k": stoch_k,
        "mfi": mfi,
        "reason": (f"RSI {rsi:.1f} нейтрален, осцилляторы перегреты"
                   if triggered else "осцилляторы согласованы с RSI"),
    }


def check_liquidity_ahead(close: np.ndarray, high: np.ndarray,
                          low: np.ndarray, atr_last: float,
                          threshold_pct: float = 1.5,
                          window: int = 30) -> dict:
    """Точка 3: ликвидность по ходу движения ≤ threshold_pct (1.5%).

    Определяем направление последнего движения (5 баров), ищем магниты
    (swing-точки) в этом направлении в пределах 1.5%.
    """
    n = len(close)
    if n < window + 5:
        return {"triggered": False, "reason": "мало баров"}

    S0 = float(close[-1])
    direction = 1 if close[-1] > close[-5] else (-1 if close[-1] < close[-5] else 0)
    if direction == 0:
        return {"triggered": False, "reason": "нет направления"}

    threshold = S0 * threshold_pct / 100
    if direction == 1:
        # Ищем swing-high (стопы покупателей) выше S0
        recent_hi = float(np.max(high[-window:]))
        dist = recent_hi - S0
        triggered = bool(0 < dist <= threshold)
        return {
            "triggered": triggered,
            "direction": "UP",
            "target": recent_hi,
            "dist_pct": float(dist / S0 * 100),
            "reason": (f"swing-high {recent_hi:.4f} в {dist/S0*100:.2f}% — ловушка"
                       if triggered else "ликвидности по ходу нет ≤1.5%"),
        }
    else:
        recent_lo = float(np.min(low[-window:]))
        dist = S0 - recent_lo
        triggered = bool(0 < dist <= threshold)
        return {
            "triggered": triggered,
            "direction": "DOWN",
            "target": recent_lo,
            "dist_pct": float(dist / S0 * 100),
            "reason": (f"swing-low {recent_lo:.4f} в {dist/S0*100:.2f}% — ловушка"
                       if triggered else "ликвидности по ходу нет ≤1.5%"),
        }


def check_institutional_behind(close: np.ndarray, volume: np.ndarray,
                               vp: dict, atr_last: float,
                               window: int = 50) -> dict:
    """Точка 4: институциональный интерес за спиной (POC в обратной стороне).

    Если последние 5 баров идут UP, а POC ниже S0 (за спиной), значит
    крупняк ждёт возврата к POC.
    """
    n = len(close)
    if n < 6:
        return {"triggered": False, "reason": "мало баров"}

    S0 = float(close[-1])
    direction = 1 if close[-1] > close[-5] else (-1 if close[-1] < close[-5] else 0)
    if direction == 0:
        return {"triggered": False, "reason": "нет направления"}

    poc = vp.get("POC") if vp else None
    if poc is None:
        return {"triggered": False, "reason": "POC недоступен"}
    poc = float(poc)

    # «За спиной» = в обратной стороне от текущего движения
    if direction == 1 and poc < S0:
        # Движение UP, POC ниже → крупняк ждёт возврата вниз
        return {
            "triggered": True,
            "poc": poc,
            "behind_pct": float((S0 - poc) / S0 * 100),
            "reason": f"движение UP, POC {poc:.4f} за спиной ({(S0-poc)/S0*100:.2f}%) — возврат",
        }
    if direction == -1 and poc > S0:
        return {
            "triggered": True,
            "poc": poc,
            "behind_pct": float((poc - S0) / S0 * 100),
            "reason": f"движение DOWN, POC {poc:.4f} за спиной ({(poc-S0)/S0*100:.2f}%) — возврат",
        }
    return {
        "triggered": False,
        "poc": poc,
        "reason": "POC по ходу движения, не за спиной",
    }


# ════════════════════════════════════════════════════════════════════════════
#   ОБЪЕДИНЁННАЯ ОЦЕНКА
# ════════════════════════════════════════════════════════════════════════════


def compute_manip_score(high: np.ndarray, low: np.ndarray,
                        close: np.ndarray, volume: np.ndarray,
                        atr: np.ndarray,
                        df=None,
                        atr_last: float = 0.0,
                        vp: dict = None,
                        levels: list[float] = None) -> dict:
    """Манипуляция через 2 системы.

    1) Legacy (ТЗ v3.0 §5): hunt + vol_anom + spread + pressure.
    2) V8-чек-лист (v3.2): CVD-div + osc-overheat + liquidity-ahead + inst-behind.

    Финальный score: max(legacy, v8_count/4).
    Метка ДА если ≥3 из 4 пунктов v8 ИЛИ legacy_score ≥ 0.6.
    """
    # Legacy (формулы строго по ТЗ §5.1-5.4)
    hunt = detect_hunt(high, low, close, levels=levels)
    vol_anom = detect_vol_anomaly(volume)
    spread_anom = detect_spread_anomaly(high, low, atr)
    pressure = compute_pressure(close)
    legacy_score = (MANIP_WEIGHTS["hunt"] * hunt +
                    MANIP_WEIGHTS["vol_anom"] * vol_anom +
                    MANIP_WEIGHTS["spread"] * spread_anom +
                    MANIP_WEIGHTS["pressure"] * abs(pressure - 0.5) * 2)

    # V8 чек-лист
    c1 = check_cvd_divergence(close, df)
    c2 = check_oscillator_overheat(df)
    c3 = check_liquidity_ahead(close, high, low, atr_last)
    c4 = check_institutional_behind(close, volume, vp or {}, atr_last)
    v8_count = sum(1 for c in (c1, c2, c3, c4) if c.get("triggered"))
    v8_score = v8_count / 4.0

    # Финальный score
    score = max(legacy_score, v8_score)
    likely = (v8_count >= 3) or (legacy_score >= 0.6)

    return {
        # Legacy
        "hunt": float(hunt),
        "vol_anom": float(vol_anom),
        "spread_anom": float(spread_anom),
        "pressure": float(pressure),
        "legacy_score": float(legacy_score),
        # V8
        "v8_checklist": {
        "1_volume_pressure_divergence": {**c1, "source": "OHLCV proxy; not exchange CVD"},
            "2_oscillator_overheat": c2,
            "3_liquidity_ahead": c3,
            "4_institutional_behind": c4,
            "triggered_count": v8_count,
        },
        "v8_score": float(v8_score),
        # Финал
        "manip_score": float(score),
        "manipulation_likely": bool(likely),
        "spec_version": "v3.2 (legacy + v8 4-checklist)",
    }
