"""
v3.1 — Старший тренд через ZigZag.

Назначение: дать «структурный» сигнал направления на старшем масштабе,
независимо от HMM(1H). HMM смотрит последнее ~1000 баров через PCA, она
«близорука» и может видеть БОКОВОЙ режим внутри коррекции волны C
нисходящего тренда (как в #100 vs #357 на NG 1H).

Алгоритм:
  1. ZigZag по close с порогом threshold_pct (по умолчанию 5%).
  2. Последний значимый pivot → направление текущей волны.
  3. По двум последним pivot-точкам считаем wave_extent_pct.

Возврат: {direction, last_pivot_price, last_pivot_idx, wave_extent_pct,
          pivots_count, threshold_pct, source}.

ZigZag-логика повторяет ta_v8.py:compute_zigzag (которая была удалена
при откате v8-правок) — реализация компактная, без зависимостей.
"""
from __future__ import annotations
import numpy as np
import pandas as pd


def compute_zigzag(close: np.ndarray, threshold_pct: float = 5.0
                   ) -> list[dict]:
    """ZigZag по close: возвращает pivot-точки {idx, price, type: 'H'|'L'}."""
    n = len(close)
    if n < 3:
        return []

    pivots: list[dict] = []
    direction = 0  # 0=undef, +1=up, -1=down
    last_idx = 0
    last_price = float(close[0])

    for i in range(1, n):
        price = float(close[i])
        change_pct = (price - last_price) / max(abs(last_price), 1e-10) * 100

        if direction == 0:
            if abs(change_pct) >= threshold_pct:
                direction = 1 if change_pct > 0 else -1
                pivots.append({
                    "idx": last_idx,
                    "price": last_price,
                    "type": "L" if direction == 1 else "H",
                })
                last_idx = i
                last_price = price
        elif direction == 1:
            # Восходящая волна. Обновляем максимум или фиксируем разворот.
            if price > last_price:
                last_idx = i
                last_price = price
            elif (last_price - price) / last_price * 100 >= threshold_pct:
                pivots.append({"idx": last_idx, "price": last_price, "type": "H"})
                direction = -1
                last_idx = i
                last_price = price
        else:  # direction == -1
            if price < last_price:
                last_idx = i
                last_price = price
            elif (price - last_price) / last_price * 100 >= threshold_pct:
                pivots.append({"idx": last_idx, "price": last_price, "type": "L"})
                direction = 1
                last_idx = i
                last_price = price

    # Финальный pivot — текущая «недозавершённая» волна.
    pivots.append({
        "idx": last_idx,
        "price": last_price,
        "type": "H" if direction == 1 else ("L" if direction == -1 else "?"),
    })
    return pivots


def compute_senior_trend(df: pd.DataFrame, atr_last: float,
                         threshold_pct: float = 5.0) -> dict:
    """Старший тренд из ZigZag.

    Args:
        df: DataFrame с колонками close, time
        atr_last: ATR (для отнормировки wave_extent в ×ATR)
        threshold_pct: порог разворота ZigZag (%) — по умолчанию 5%.

    Returns:
        {
            direction: "BULL" | "BEAR" | "RANGE",
            last_pivot_price: float,
            last_pivot_idx: int,
            last_pivot_type: "H" | "L",
            prev_pivot_price: float,
            wave_extent_pct: float,         # размах последней волны %
            wave_extent_atr: float,         # тот же размах в ×ATR
            pivots_count: int,
            threshold_pct: float,
            source: "zigzag",
            note: str,
        }
    """
    if len(df) < 30:
        return {
            "direction": "RANGE",
            "last_pivot_price": float(df["close"].iloc[-1]) if len(df) else 0.0,
            "last_pivot_idx": len(df) - 1 if len(df) else 0,
            "last_pivot_type": "?",
            "prev_pivot_price": 0.0,
            "wave_extent_pct": 0.0,
            "wave_extent_atr": 0.0,
            "pivots_count": 0,
            "threshold_pct": threshold_pct,
            "source": "zigzag",
            "note": "недостаточно данных для ZigZag",
        }

    close = df["close"].values.astype(float)
    pivots = compute_zigzag(close, threshold_pct=threshold_pct)

    if len(pivots) < 2:
        # Нет ни одного завершённого разворота — берём промежуточный сигнал
        # по наклону close[-50:] vs close[-100:].
        n = len(close)
        if n >= 50:
            slope = float(close[-1] - close[-50])
            direction = "BULL" if slope > 0 else ("BEAR" if slope < 0 else "RANGE")
        else:
            direction = "RANGE"
        return {
            "direction": direction,
            "last_pivot_price": float(close[-1]),
            "last_pivot_idx": n - 1,
            "last_pivot_type": "?",
            "prev_pivot_price": float(close[0]),
            "wave_extent_pct": 0.0,
            "wave_extent_atr": 0.0,
            "pivots_count": len(pivots),
            "threshold_pct": threshold_pct,
            "source": "slope_fallback",
            "note": "ZigZag не выявил волн — fallback на slope",
        }

    last = pivots[-1]
    prev = pivots[-2]

    # Направление по последней волне (от prev к last).
    if last["price"] > prev["price"]:
        direction = "BULL"
    elif last["price"] < prev["price"]:
        direction = "BEAR"
    else:
        direction = "RANGE"

    wave_extent_pct = (last["price"] - prev["price"]) / max(abs(prev["price"]), 1e-10) * 100
    wave_extent_atr = (
        abs(last["price"] - prev["price"]) / atr_last if atr_last > 0 else 0.0
    )

    return {
        "direction": direction,
        "last_pivot_price": float(last["price"]),
        "last_pivot_idx": int(last["idx"]),
        "last_pivot_type": last["type"],
        "prev_pivot_price": float(prev["price"]),
        "wave_extent_pct": float(wave_extent_pct),
        "wave_extent_atr": float(wave_extent_atr),
        "pivots_count": len(pivots),
        "threshold_pct": float(threshold_pct),
        "source": "zigzag",
        "note": f"волна {prev['type']}→{last['type']}, размах {wave_extent_atr:.1f}×ATR",
    }


def _resample_to_higher_tf(df: pd.DataFrame, tf_hours: float,
                           target_hours: float = 24.0) -> pd.DataFrame:
    """v3.2 #5: Аггрегация DataFrame в свечи старшего ТФ.

    Например, 1H → 1D: группируем по календарному дню, берём первый/max/min/last.
    Если tf_hours уже >= target_hours, возвращаем df как есть.
    """
    if tf_hours >= target_hours:
        return df
    if "time" not in df.columns:
        return df
    g = df.copy()
    g["time"] = pd.to_datetime(g["time"])
    # Календарный bucket
    if target_hours == 24:
        g["bucket"] = g["time"].dt.normalize()
    elif target_hours == 168:
        g["bucket"] = g["time"].dt.to_period("W").dt.start_time
    else:
        g["bucket"] = g["time"].dt.floor(f"{int(target_hours)}h")
    daily = g.groupby("bucket", sort=True).agg(
        open=("open", "first"),
        high=("high", "max"),
        low=("low", "min"),
        close=("close", "last"),
        volume=("volume", "sum"),
    ).reset_index().rename(columns={"bucket": "time"})
    return daily


def compute_multi_tf_trend(df: pd.DataFrame, tf_hours: float, atr_last: float,
                           threshold_pct: float = 5.0) -> dict:
    """v3.2 #5: ZigZag на текущем + старшем ТФ.

    Старший ТФ = max(24, 4×tf_hours). Если tf_hours >= 24, старший = 168 (1W).

    Returns:
        {
            current: {dir, wave_atr, ...},   # senior_trend на текущем ТФ
            higher: {dir, wave_atr, ...},    # на старшем ТФ
            consensus: "BULL"|"BEAR"|"RANGE"|"CONFLICT",
            note: str
        }
    """
    current = compute_senior_trend(df, atr_last, threshold_pct)

    # Решаем какой старший ТФ
    if tf_hours < 24:
        higher_tf = 24.0  # 1D
        label = "1D"
    elif tf_hours < 168:
        higher_tf = 168.0  # 1W
        label = "1W"
    else:
        # Уже >= 1W, нет старшего
        return {
            "current": current,
            "higher": None,
            "higher_tf_label": None,
            "consensus": current["direction"],
            "note": "tf_hours ≥ 1W, старший ТФ не используется",
        }

    df_higher = _resample_to_higher_tf(df, tf_hours, higher_tf)
    if len(df_higher) < 30:
        return {
            "current": current,
            "higher": None,
            "higher_tf_label": label,
            "consensus": current["direction"],
            "note": f"данных {label} недостаточно ({len(df_higher)} баров)",
        }
    higher = compute_senior_trend(df_higher, atr_last * (higher_tf / max(tf_hours, 1)),
                                   threshold_pct)

    # Консенсус
    if higher["direction"] == current["direction"]:
        consensus = current["direction"]
        note = f"оба ТФ согласны: {consensus}"
    elif higher["direction"] == "RANGE":
        consensus = current["direction"]
        note = f"{label} в боковике, берём текущий {current['direction']}"
    elif current["direction"] == "RANGE":
        consensus = higher["direction"]
        note = f"текущий в боковике, берём {label}: {higher['direction']}"
    else:
        # Прямой конфликт: BULL vs BEAR → старший побеждает (Элдер: «никогда не торгуем против тренда»)
        consensus = higher["direction"]
        note = (f"конфликт {label}({higher['direction']}) vs текущий"
                f"({current['direction']}) → приоритет {label}")

    return {
        "current": current,
        "higher": higher,
        "higher_tf_label": label,
        "consensus": consensus,
        "note": note,
    }


def reconcile_direction(hmm_direction: str, senior_direction: str,
                        senior_wave_atr: float,
                        wave_strength_threshold: float = 3.0) -> dict:
    """Согласование HMM(1H) и старшего ZigZag-направления.

    Правило:
      - Если ZigZag-волна сильная (≥3×ATR) И направления конфликтуют →
        отдаём приоритет ZigZag (старший контекст важнее).
      - Иначе оставляем HMM.

    Args:
        hmm_direction: "BULL"/"BEAR"/"NEUTRAL" или "BOKOВОЙ"
        senior_direction: "BULL"/"BEAR"/"RANGE"
        senior_wave_atr: размах волны в ATR
        wave_strength_threshold: минимум ATR для приоритета (default 3.0)

    Returns:
        {chosen_direction, source: "hmm"|"senior_zigzag"|"consensus", reason}
    """
    # Нормализация
    h = (hmm_direction or "").upper()
    s = (senior_direction or "").upper()
    if h in ("NEUTRAL", "БОКОВОЙ", "FLAT"):
        h = "RANGE"
    if s in ("NEUTRAL", "БОКОВОЙ", "FLAT"):
        s = "RANGE"

    if h == s:
        return {
            "chosen_direction": h,
            "source": "consensus",
            "reason": "HMM и ZigZag согласованы",
        }

    # Конфликт: смотрим силу волны
    if senior_wave_atr >= wave_strength_threshold and s in ("BULL", "BEAR"):
        return {
            "chosen_direction": s,
            "source": "senior_zigzag",
            "reason": (f"ZigZag-волна {senior_wave_atr:.1f}×ATR ≥ "
                       f"{wave_strength_threshold}×ATR → приоритет старшего"),
        }

    # Иначе HMM
    return {
        "chosen_direction": h,
        "source": "hmm",
        "reason": (f"ZigZag-волна {senior_wave_atr:.1f}×ATR недостаточно "
                   f"сильна для override (порог {wave_strength_threshold}×ATR)"),
    }
