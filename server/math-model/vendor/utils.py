"""
Математическая модель v2.6.3 — утилиты.
"""
import numpy as np


def comparison_sign(delta,scale,ulps=64):
    """Numerical equality band tied to price units, not an economic tolerance."""
    delta,scale=np.asarray(delta,float),np.asarray(scale,float)
    tolerance=ulps*np.finfo(float).eps*np.abs(scale)
    return np.where(np.abs(delta)<=tolerance,0.,np.sign(delta))


def candle_pressure(high,low,close):
    """Scale-stable OHLC pressure proxy; never a measured trade delta."""
    h,l,c=(np.asarray(a,float) for a in (high,low,close))
    span=h-l
    scale=np.maximum.reduce([np.abs(h),np.abs(l),np.abs(c)])
    imbalance=(c-l)-(h-c)
    tolerance=64*np.finfo(float).eps*scale
    imbalance=np.where(np.abs(imbalance)<=tolerance,0.,imbalance)
    return np.divide(imbalance,span,out=np.zeros_like(c),where=span>tolerance)


def calc_rolling_std(values,period,ddof=1):
    """Independent finite windows avoid removal-roundoff in rolling variance."""
    values=np.asarray(values,float)
    result=np.full(len(values),np.nan)
    if len(values)>=period:
        windows=np.lib.stride_tricks.sliding_window_view(values,period)
        result[period-1:]=np.std(windows,axis=1,ddof=ddof)
    return result


def human_time(bars: float, tf_hours: float) -> str:
    """Перевод количества баров в человекочитаемое время.

    Минимум = 1 бар × tf_hours (не может быть меньше одного бара).
    Слово «свечей» ЗАПРЕЩЕНО (модель v2.6.3, п.1.3.4).

    Формат зависит от длительности:
        < 1 часа            → «~N мин»
        1..24 часа          → «~N ч»
        1..7 дней           → «~N дн» (с десятыми при необходимости)
        >= 7 дней           → «~N нед»
    """
    bars = max(bars, 1.0)
    total_hours = bars * tf_hours
    total_hours = max(total_hours, tf_hours)  # минимум один бар

    # < 1 часа — считаем в минутах (важно для 1m/5m/15m/30m ТФ)
    if total_hours < 1.0:
        minutes = max(round(total_hours * 60), 1)
        return f"~{minutes} мин"

    # < 24 часов — часы
    if total_hours < 24:
        hours = round(total_hours)
        if hours <= 0:
            hours = 1
        return f"~{hours} ч"

    # < 7 дней — дни
    if total_hours < 24 * 7:
        days = total_hours / 24.0
        if days >= 10:
            return f"~{int(round(days))} дн"
        return f"~{round(days, 1)} дн"

    # иначе — недели
    weeks = total_hours / (24.0 * 7.0)
    if weeks >= 10:
        return f"~{int(round(weeks))} нед"
    return f"~{round(weeks, 1)} нед"


def detect_tf_hours(time_series) -> float:
    """Определить таймфрейм по МОДЕ шага между свечами (в часах).

    Мода надёжнее медианы — устойчива к пропускам и дубликатам.
    Округляет к ближайшему стандартному ТФ.

    v3.2 fix: pandas 2.x+ использует datetime64[us] (микросекунды),
    а не datetime64[ns]. Деление на 1e9 давало ×1000 ошибку.
    Теперь используем pd.to_timedelta для универсальности.
    """
    import pandas as pd

    standard_tfs = [
        1/60, 3/60, 5/60, 15/60, 30/60,  # 1m, 3m, 5m, 15m, 30m
        1, 2, 4, 8, 12, 24, 168,          # 1H..1W
    ]

    ts = pd.to_datetime(time_series)
    # Универсальный способ: pd.Series diff → total_seconds
    td = ts.diff().dropna()
    diffs = td.dt.total_seconds().values / 3600.0  # секунды → часы
    positive = diffs[diffs > 0.001]  # > 3.6 сек (отсекаем шум)
    if len(positive) == 0:
        return 1.0

    # Округляем каждый diff к ближайшему стандартному ТФ
    rounded = np.array([min(standard_tfs, key=lambda s: abs(s - d)) for d in positive])

    # Мода — самый частый стандартный ТФ
    unique, counts = np.unique(rounded, return_counts=True)
    mode_tf = float(unique[np.argmax(counts)])
    return mode_tf


def tf_label(tf_hours: float) -> str:
    """Человекочитаемая метка ТФ."""
    if tf_hours <= 0:
        return "?"
    elif tf_hours < 1:
        m = round(tf_hours * 60)
        return f"{max(m, 1)}m"
    elif tf_hours < 24:
        h = int(tf_hours) if tf_hours == int(tf_hours) else tf_hours
        return f"{h}H"
    elif tf_hours < 168:
        return f"{int(tf_hours / 24)}D"
    else:
        return f"{int(tf_hours / 168)}W"


def snap_to_level(price: float, levels: list[float], max_dist: float) -> float | None:
    """Привязка цены к ближайшему уровню, если расстояние < max_dist."""
    if not levels:
        return None
    dists = np.abs(np.array(levels) - price)
    idx = np.argmin(dists)
    if dists[idx] < max_dist:
        return levels[idx]
    return None


def robust_standardize(X: np.ndarray) -> np.ndarray:
    """Робастная стандартизация: медиана и MAD × 1.4826."""
    med = np.median(X, axis=0)
    mad = np.median(np.abs(X - med), axis=0) * 1.4826
    mad[mad < 1e-10] = 1.0
    return (X - med) / mad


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
    atr = np.full_like(tr, np.nan, dtype=float)
    atr[period - 1] = np.mean(tr[:period])
    for i in range(period, len(tr)):
        atr[i] = (atr[i - 1] * (period - 1) + tr[i]) / period
    return atr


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


def calc_sma(data: np.ndarray, period: int) -> np.ndarray:
    """SMA — Simple Moving Average."""
    sma = np.full_like(data, np.nan, dtype=float)
    if len(data)>=period:
        windows=np.lib.stride_tricks.sliding_window_view(data,period)
        sma[period-1:]=windows.mean(axis=1)
    return sma


def calc_rsi(close: np.ndarray, period: int = 14) -> np.ndarray:
    """RSI — Relative Strength Index."""
    if len(close) <= period:
        return np.full(len(close), np.nan, dtype=float)
    delta = np.diff(close)
    gain = np.where(delta > 0, delta, 0.0)
    loss = np.where(delta < 0, -delta, 0.0)
    avg_gain = np.full(len(close), np.nan)
    avg_loss = np.full(len(close), np.nan)
    avg_gain[period] = np.mean(gain[:period])
    avg_loss[period] = np.mean(loss[:period])
    for i in range(period + 1, len(close)):
        avg_gain[i] = (avg_gain[i - 1] * (period - 1) + gain[i - 1]) / period
        avg_loss[i] = (avg_loss[i - 1] * (period - 1) + loss[i - 1]) / period
    rsi = np.full(len(close), np.nan)
    total=avg_gain+avg_loss
    np.divide(100*avg_gain,total,out=rsi,where=np.isfinite(total)&(total>0))
    rsi[(avg_gain == 0) & (avg_loss == 0)] = 50.0
    return rsi


def calc_alma(data: np.ndarray, period: int = 20, offset: float = 0.85,
              sigma: float = 6.0) -> np.ndarray:
    """ALMA — Arnaud Legoux Moving Average."""
    alma = np.full_like(data, np.nan, dtype=float)
    m = offset * (period - 1)
    s = period / sigma
    w = np.exp(-((np.arange(period) - m) ** 2) / (2 * s * s))
    w /= w.sum()
    for i in range(period - 1, len(data)):
        alma[i] = np.dot(w, data[i - period + 1:i + 1])
    return alma


def calc_macd(close: np.ndarray, fast: int = 12, slow: int = 26,
              signal: int = 9) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """MACD line, Signal line, Histogram."""
    ema_fast = calc_ema(close, fast)
    ema_slow = calc_ema(close, slow)
    macd_line = ema_fast - ema_slow
    valid = ~np.isnan(macd_line)
    signal_line = np.full_like(close, np.nan, dtype=float)
    first_valid = np.argmax(valid)
    if np.sum(valid) >= signal:
        signal_line[first_valid:] = calc_ema(macd_line[first_valid:], signal)
    histogram = macd_line - signal_line
    return macd_line, signal_line, histogram


def calc_stochastic(high: np.ndarray, low: np.ndarray, close: np.ndarray,
                    k_period: int = 14, d_period: int = 3
                    ) -> tuple[np.ndarray, np.ndarray]:
    """%K and %D stochastic oscillator."""
    k = np.full_like(close, np.nan, dtype=float)
    if len(close)>=k_period:
        hh=np.lib.stride_tricks.sliding_window_view(high,k_period).max(axis=1)
        ll=np.lib.stride_tricks.sliding_window_view(low,k_period).min(axis=1)
        denom=hh-ll
        current=close[k_period-1:]
        values=np.full(len(current),50.)
        np.divide(current-ll,denom,out=values,where=denom>0)
        values=np.where(denom>0,values*100,50.)
        # Exact chart boundaries can otherwise become 79.999999999/80.000000001
        # solely when a contract is quoted in another price unit.
        snapped=np.zeros(len(current),bool)
        for boundary in (0.,20.,50.,80.,100.):
            equal=(denom>0)&~snapped&(comparison_sign(current-(ll+boundary/100*denom),np.maximum(np.abs(hh),np.abs(ll)))==0)
            values[equal]=boundary
            snapped|=equal
        k[k_period-1:]=values
    d = calc_sma(k, d_period)
    return k, d


def calc_obv(close: np.ndarray, volume: np.ndarray) -> np.ndarray:
    """On-Balance Volume."""
    obv = np.zeros_like(close, dtype=float)
    for i in range(1, len(close)):
        if close[i] > close[i - 1]:
            obv[i] = obv[i - 1] + volume[i]
        elif close[i] < close[i - 1]:
            obv[i] = obv[i - 1] - volume[i]
        else:
            obv[i] = obv[i - 1]
    return obv


def calc_mfi(high: np.ndarray, low: np.ndarray, close: np.ndarray,
             volume: np.ndarray, period: int = 14) -> np.ndarray:
    """MFI: equal typical prices contribute to neither flow.

    No directional money flow in the full window leaves MFI undefined (NaN),
    rather than fabricating buying/selling pressure from a zero denominator.
    """
    tp = (high + low + close) / 3.0
    rmf = tp * volume
    mfi = np.full_like(close, np.nan, dtype=float)
    if len(close)>period:
        change=comparison_sign(tp[1:]-tp[:-1],np.maximum(np.abs(tp[1:]),np.abs(tp[:-1])))
        positive=np.where(change>0,rmf[1:],0.)
        negative=np.where(change<0,rmf[1:],0.)
        # Preserve the scalar reference's LEFT-TO-RIGHT summation in each
        # window. Prefix subtraction / pairwise sum subtly changes values.
        pos=np.lib.stride_tricks.sliding_window_view(positive,period).cumsum(axis=1)[:,-1]
        neg=np.lib.stride_tricks.sliding_window_view(negative,period).cumsum(axis=1)[:,-1]
        np.divide(100.*pos,pos+neg,out=mfi[period:],where=(pos+neg)>0)
    return mfi


def calc_cmf(high: np.ndarray, low: np.ndarray, close: np.ndarray,
             volume: np.ndarray, period: int = 20) -> np.ndarray:
    """Chaikin Money Flow."""
    mfm = candle_pressure(high,low,close)
    mfv = mfm * volume
    cmf = np.full_like(close, np.nan, dtype=float)
    for i in range(period - 1, len(close)):
        sv = np.sum(volume[i - period + 1:i + 1])
        if sv > 0:
            cmf[i] = np.sum(mfv[i - period + 1:i + 1]) / sv
        else:
            cmf[i] = 0.0
    return cmf


def calc_ad(high: np.ndarray, low: np.ndarray, close: np.ndarray,
            volume: np.ndarray) -> np.ndarray:
    """Accumulation/Distribution line."""
    mfm = candle_pressure(high,low,close)
    mfv = mfm * volume
    return np.cumsum(mfv)


def calc_elder_force(close: np.ndarray, volume: np.ndarray,
                     period: int = 13) -> np.ndarray:
    """Elder Force Index."""
    fi = np.zeros_like(close, dtype=float)
    fi[1:] = (close[1:] - close[:-1]) * volume[1:]
    return calc_ema(fi, period)
