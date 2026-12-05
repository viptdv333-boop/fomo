"""
Математическая модель v2.6.3 — Блок 1: Подготовка данных.

Парсинг CSV, outlier filter, base stats, GARCH(1,1), Local Vol, regime params.
"""
import numpy as np
import pandas as pd
from scipy.interpolate import interp1d

from config import (
    OUTLIER_LOG_RETURN_THRESHOLD, GARCH_OMEGA_BOUNDS, GARCH_ALPHA_BOUNDS,
    GARCH_BETA_BOUNDS, LOCAL_VOL_BINS, LOCAL_VOL_MIN_OBS, N_REGIMES,
    MC_MR_POC_WINDOW, LEVELS_VP_BINS, LEVELS_VP_VAH_VAL_THRESHOLD,
)
from utils import detect_tf_hours, calc_atr


REQUIRED_COLUMNS = ["time", "open", "high", "low", "close", "volume"]

OPTIONAL_GROUPS = {
    "price_channels_ma": [
        "ALMA 20", "ALMA 50", "ALMA 200", "Upper", "Basis", "Lower",
        "Upper Band #1", "Lower Band #1", "VWAP",
    ],
    "volume_delta": [
        "Volume MA", "CVD (Open)", "CVD (High)", "CVD (Low)", "CVD (Close)",
    ],
    "oscillators": ["RSI", "%K", "%D", "MACD", "Signal line", "Histogram", "MF"],
    "rsi_divergences": [
        "Regular Bullish", "Hidden Bullish", "Regular Bearish", "Hidden Bearish",
    ],
    "vsa_money_flow": [
        "Elder Force Index", "Accumulation/Distribution", "CMF", "ATR",
    ],
}


def load_csv(path: str, *, known_until=None, tf_hours=None) -> pd.DataFrame:
    """Загрузить CSV с auto-detect разделителя, привести колонки."""
    # Пробуем разделители
    for sep in [",", ";", "\t"]:
        try:
            df = pd.read_csv(path, sep=sep, engine="python")
            if len(df.columns) >= 6:
                break
        except Exception:
            continue
    else:
        raise ValueError(f"Не удалось прочитать CSV: {path}")

    # Нормализация имён колонок (убираем пробелы в начале/конце)
    df.columns = [c.strip() for c in df.columns]

    # Маппинг русских названий на английские (TradingView RU)
    RU_EN_MAP = {
        "CVD (Цена откр.)": "CVD (Open)",
        "CVD (Макс.": "CVD (High)",
        "CVD (Макс.)": "CVD (High)",
        "CVD (Мин.)": "CVD (Low)",
        "CVD (Мин.": "CVD (Low)",
        "CVD (Закрыть)": "CVD (Close)",
        "CVD (Закрыть": "CVD (Close)",
    }
    df.columns = [RU_EN_MAP.get(c, c) for c in df.columns]

    # Дедупликация колонок (Volume и Volume MA могут дублироваться)
    seen = {}
    new_cols = []
    for c in df.columns:
        if c in seen:
            seen[c] += 1
            new_cols.append(f"{c}_{seen[c]}")
        else:
            seen[c] = 0
            new_cols.append(c)
    df.columns = new_cols

    # Проверка обязательных колонок (case-insensitive)
    col_lower = {c.lower(): c for c in df.columns}
    for req in REQUIRED_COLUMNS:
        if req.lower() not in col_lower:
            raise ValueError(f"Отсутствует обязательная колонка: {req}")

    # Переименовываем в нижний регистр для обязательных
    rename_map = {}
    for req in REQUIRED_COLUMNS:
        actual = col_lower[req.lower()]
        if actual != req:
            rename_map[actual] = req
    if rename_map:
        df = df.rename(columns=rename_map)

    # Парсинг времени
    df["time"] = pd.to_datetime(df["time"])
    df = df.sort_values("time").reset_index(drop=True)
    if known_until is not None:
        if tf_hours is None or not np.isfinite(tf_hours) or tf_hours<=0:
            raise ValueError('A positive source timeframe is required for a causal CSV cut')
        origin = pd.Timestamp(known_until)
        if origin.tz is None:
            origin = origin.tz_localize('UTC')
        times = df.time if df.time.dt.tz is not None else df.time.dt.tz_localize('UTC')
        # Cut before numeric/geometry checks: invalid future prices must not
        # change which known training observations are accepted.
        df = df[times+pd.Timedelta(hours=tf_hours)<=origin].reset_index(drop=True)

    # Числовые колонки
    for col in ["open", "high", "low", "close", "volume"]:
        df[col] = pd.to_numeric(df[col], errors="coerce")
    df = df.dropna(subset=["open", "high", "low", "close", "volume"])

    # Candle exports may contain arbitrary chart indicators. They never enter
    # the model: every derived quantity is recomputed from these six fields.
    df = df.loc[:, REQUIRED_COLUMNS].reset_index(drop=True)
    if df.empty or df['time'].duplicated().any():
        raise ValueError('Empty candles or duplicate timestamps')
    values = df[REQUIRED_COLUMNS[1:]].to_numpy(dtype=float)
    if not np.isfinite(values).all() or (df[['open','high','low','close']] <= 0).any().any():
        raise ValueError('Candles must contain finite positive prices')
    if (df['volume'] < 0).any() or (df['high'] < df[['open','close','low']].max(axis=1)).any() or (df['low'] > df[['open','close','high']].min(axis=1)).any():
        raise ValueError('Invalid candle geometry or negative volume')
    return df


def detect_available_columns(df: pd.DataFrame) -> dict[str, list[str]]:
    """Какие опциональные колонки есть в CSV."""
    available = {}
    cols_set = set(df.columns)
    for group, columns in OPTIONAL_GROUPS.items():
        found = [c for c in columns if c in cols_set]
        if found:
            available[group] = found
    return available


def compute_log_returns(close: np.ndarray) -> np.ndarray:
    """log_return(i) = ln(close(i) / close(i-1))"""
    returns = np.log(close[1:] / close[:-1])
    return np.concatenate([[0.0], returns])


def filter_outliers(returns: np.ndarray,
                    threshold: float = OUTLIER_LOG_RETURN_THRESHOLD
                    ) -> np.ndarray:
    """Маска выбросов: |log_return| > threshold."""
    outlier_mask = np.abs(returns) > threshold
    return outlier_mask


def compute_base_stats(df: pd.DataFrame) -> dict:
    """Базовая статистика: returns, mu, S0."""
    close = df["close"].values.astype(float)
    returns = compute_log_returns(close)
    outlier_mask = filter_outliers(returns)
    clean_returns = returns[~outlier_mask]

    mu = float(np.mean(clean_returns))
    sigma = float(np.std(clean_returns))
    S0 = float(close[-1])

    return {
        "returns": returns,
        "clean_returns": clean_returns,
        "outlier_mask": outlier_mask,
        "mu": mu,
        "sigma": sigma,
        "S0": S0,
    }


def feasible_garch_parameters(omega, alpha, beta):
    """Enforce SLSQP constraints without accepting an explosive GARCH law.

    SLSQP's default function/constraint tolerance is 1e-6. A successful
    boundary fit can exceed alpha+beta=1 by a few rounding units. Repair only
    violations within that solver tolerance; record the original coefficients.
    Feasible fits are returned bit-for-bit unchanged. This is not a fit to
    future returns and does not remove a historical contract from the bank.
    """
    original = np.array([omega, alpha, beta], dtype=float)
    tolerance = 1e-6
    if (not np.isfinite(original).all() or omega <= 0 or
            min(alpha, beta) < -tolerance or alpha + beta > 1 + tolerance):
        raise ValueError('GARCH optimizer returned infeasible parameters')
    coefficients = np.maximum(original[1:], 0.)
    if coefficients.sum() > 1.:
        coefficients /= coefficients.sum()
    correction = None
    if not np.array_equal(coefficients, original[1:]):
        correction = dict(original_alpha=float(alpha), original_beta=float(beta),
                          solver_constraint_tolerance=tolerance,
                          method='nonnegative coefficients; normalize only a solver-tolerance boundary excess')
    return float(omega), float(coefficients[0]), float(coefficients[1]), correction


def calibrate_garch(clean_returns: np.ndarray) -> dict:
    """GARCH(1,1) калибровка через arch library."""
    try:
        from arch import arch_model
        # Убираем нулевой return
        r = clean_returns[clean_returns != 0.0]
        if len(r) < 50:
            raise ValueError("Недостаточно данных для GARCH")

        model = arch_model(r * 100, vol="Garch", p=1, q=1, dist="normal",
                           mean="Zero", rescale=False)
        res = model.fit(disp="off", options={"maxiter": 500})

        omega = res.params.get("omega", 0.01)
        alpha = res.params.get("alpha[1]", 0.05)
        beta = res.params.get("beta[1]", 0.90)

        # Перевод обратно (масштаб ×100)
        omega_raw = omega / 10000
        # arch returns ndarray for ndarray input, Series for pandas input.
        sigma2_last = float(np.asarray(res.conditional_volatility)[-1] / 100) ** 2

        if int(res.convergence_flag) != 0:
            raise ValueError('GARCH optimizer did not converge')
        omega_raw, alpha, beta, correction = feasible_garch_parameters(omega_raw, alpha, beta)
        result = {
            "omega": float(omega_raw),
            "alpha": float(alpha),
            "beta": float(beta),
            "sigma2_last": sigma2_last,
            "converged": True,
        }
        if correction is not None:
            result['numerical_constraint_repair'] = correction
        return result
    except Exception as e:
        # Fallback: простая калибровка
        var_r = float(np.var(clean_returns))
        return {
            "omega": var_r * 0.05,
            "alpha": 0.05,
            "beta": 0.90,
            "sigma2_last": var_r,
            "converged": False,
            "error": str(e),
        }


def compute_local_vol(close: np.ndarray, returns: np.ndarray,
                      outlier_mask: np.ndarray) -> callable:
    """Local Volatility: σ(S) — интерполяция по бинам цен P5..P95."""
    clean_idx = ~outlier_mask
    clean_close = close[1:][clean_idx[1:]]
    clean_ret = returns[1:][clean_idx[1:]]

    p5 = np.percentile(clean_close, 5)
    p95 = np.percentile(clean_close, 95)
    bins = np.linspace(p5, p95, LOCAL_VOL_BINS + 1)
    bin_centers = 0.5 * (bins[:-1] + bins[1:])
    bin_vols = np.zeros(LOCAL_VOL_BINS)

    for i in range(LOCAL_VOL_BINS):
        mask = (clean_close >= bins[i]) & (clean_close < bins[i + 1])
        if mask.sum() >= LOCAL_VOL_MIN_OBS:
            bin_vols[i] = np.std(clean_ret[mask])
        else:
            bin_vols[i] = np.nan

    # Интерполяция пропусков
    valid = ~np.isnan(bin_vols)
    if valid.sum() < 2:
        # Fallback: постоянная vol
        const_vol = float(np.std(clean_ret))
        return lambda s: const_vol

    f = interp1d(bin_centers[valid], bin_vols[valid],
                 kind="linear", fill_value="extrapolate")
    return f


def compute_regime_params(returns: np.ndarray, outlier_mask: np.ndarray,
                          n_regimes: int = N_REGIMES) -> dict:
    """Параметры режимов: μ_k, σ_k для k=0..n_regimes-1.

    Используем GMM для первичного разделения.
    """
    from sklearn.mixture import GaussianMixture

    clean_r = returns[~outlier_mask]
    clean_r = clean_r[clean_r != 0.0].reshape(-1, 1)

    gmm = GaussianMixture(n_components=n_regimes, covariance_type="full",
                           n_init=10, random_state=42)
    gmm.fit(clean_r)
    labels = gmm.predict(clean_r)

    mu_k = []
    sigma_k = []
    for k in range(n_regimes):
        mask = labels == k
        if mask.sum() > 0:
            mu_k.append(float(np.mean(clean_r[mask])))
            sigma_k.append(float(np.std(clean_r[mask])))
        else:
            mu_k.append(0.0)
            sigma_k.append(float(np.std(clean_r)))

    return {"mu_k": mu_k, "sigma_k": sigma_k, "n_regimes": n_regimes}


def detect_significant_extremum(df: pd.DataFrame, atr_last: float,
                                threshold_atr: float = 2.0,
                                min_bars_window: int = 30) -> dict:
    """Значимый экстремум — последняя точка, от которой цена ушла на ≥2×ATR.

    Спека v3.0 §0.5.1: алгоритм идёт от текущей свечи назад и ищет:
      - Максимум, от которого цена упала на ≥ 2×ATR
      - Минимум, от которого цена выросла на ≥ 2×ATR
    Берётся ближайший по времени, НО не ближе чем min_bars_window баров
    от текущего бара (v3.2: чтобы VP-окно было статистически значимым).

    Returns:
        {idx, time, price, type: 'high'|'low'}
        idx: индекс в df. df.iloc[idx:] — окно для VP.
    """
    n = len(df)
    if n < 20 or atr_last <= 0:
        return {"idx": max(0, n - 100), "price": float(df["close"].iloc[-1]),
                "type": "fallback", "note": "недостаточно данных"}

    closes = df["close"].values.astype(float)
    highs = df["high"].values.astype(float)
    lows = df["low"].values.astype(float)
    S0 = closes[-1]
    threshold = threshold_atr * atr_last

    # Идём назад. Минимум min_bars_window баров между экстремумом и текущим.
    # Это гарантирует, что VP строится на ≥30 барах данных.
    best_idx = None
    best_type = None
    earliest_allowed = n - 1 - min_bars_window

    for i in range(min(n - 2, earliest_allowed), max(0, n - 500), -1):
        max_drop = highs[i] - lows[i + 1:].min()
        if max_drop >= threshold:
            best_idx = i
            best_type = "high"
            break
        max_rise = highs[i + 1:].max() - lows[i]
        if max_rise >= threshold:
            best_idx = i
            best_type = "low"
            break

    if best_idx is None:
        # Fallback: 350 баров назад
        return {"idx": max(0, n - 350), "price": S0, "type": "fallback",
                "note": f"экстремум 2×ATR не найден за 500 баров"}

    price = float(highs[best_idx] if best_type == "high" else lows[best_idx])
    return {
        "idx": int(best_idx),
        "time": str(df["time"].iloc[best_idx]),
        "price": price,
        "type": best_type,
        "n_bars_from_extremum": int(n - 1 - best_idx),
        "note": f"значимый {best_type} от {threshold_atr}×ATR",
    }


def compute_volume_profile(df: pd.DataFrame, window: int = MC_MR_POC_WINDOW,
                           from_idx: int = None) -> dict:
    """Volume Profile: POC, VAH, VAL.

    Спека v3.0 §0.5.2: профиль строится от значимого экстремума до текущей свечи.
    Если from_idx передан — берём df.iloc[from_idx:]. Иначе fallback на window.
    """
    if from_idx is not None and 0 <= from_idx < len(df):
        data = df.iloc[from_idx:]
        if len(data) < 5:
            data = df.tail(window)
    else:
        data = df.tail(window)
    low_all = data["low"].values
    high_all = data["high"].values
    volume_all = data["volume"].values

    price_min = low_all.min()
    price_max = high_all.max()
    bins = np.linspace(price_min, price_max, LEVELS_VP_BINS + 1)
    vol_per_bin = np.zeros(LEVELS_VP_BINS)

    for i in range(len(data)):
        lo, hi, vol = low_all[i], high_all[i], volume_all[i]
        if hi <= lo:
            idx = np.searchsorted(bins, lo, side="right") - 1
            idx = max(0, min(idx, LEVELS_VP_BINS - 1))
            vol_per_bin[idx] += vol
        else:
            idx_lo = np.searchsorted(bins, lo, side="right") - 1
            idx_hi = np.searchsorted(bins, hi, side="right") - 1
            idx_lo = max(0, min(idx_lo, LEVELS_VP_BINS - 1))
            idx_hi = max(0, min(idx_hi, LEVELS_VP_BINS - 1))
            n_bins = idx_hi - idx_lo + 1
            for b in range(idx_lo, idx_hi + 1):
                vol_per_bin[b] += vol / n_bins

    # POC
    poc_idx = np.argmax(vol_per_bin)
    poc = float(0.5 * (bins[poc_idx] + bins[poc_idx + 1]))

    # VAH, VAL — 70% зона
    total_vol = vol_per_bin.sum()
    target = total_vol * LEVELS_VP_VAH_VAL_THRESHOLD
    cum = vol_per_bin[poc_idx]
    lo_idx = poc_idx
    hi_idx = poc_idx
    while cum < target and (lo_idx > 0 or hi_idx < LEVELS_VP_BINS - 1):
        expand_lo = vol_per_bin[lo_idx - 1] if lo_idx > 0 else 0
        expand_hi = vol_per_bin[hi_idx + 1] if hi_idx < LEVELS_VP_BINS - 1 else 0
        if expand_lo >= expand_hi and lo_idx > 0:
            lo_idx -= 1
            cum += expand_lo
        elif hi_idx < LEVELS_VP_BINS - 1:
            hi_idx += 1
            cum += expand_hi
        else:
            lo_idx -= 1
            cum += expand_lo

    val = float(bins[lo_idx])
    vah = float(bins[hi_idx + 1])

    return {"POC": poc, "VAH": vah, "VAL": val}


def prepare_data(csv_path: str, *, history_bars=None) -> dict:
    """Полная подготовка данных — точка входа для Блока 1."""
    df = load_csv(csv_path)
    if history_bars is not None:
        from history_loading import recent_history
        df = recent_history(df, history_bars)
    available_cols = {}
    base = compute_base_stats(df)

    close = df["close"].values.astype(float)
    high = df["high"].values.astype(float)
    low = df["low"].values.astype(float)

    # ATR
    atr = calc_atr(high, low, close, period=14)
    atr_last = float(atr[~np.isnan(atr)][-1]) if np.any(~np.isnan(atr)) else 0.01

    # GARCH
    garch = calibrate_garch(base["clean_returns"])

    # Local Vol
    local_vol_fn = compute_local_vol(close, base["returns"], base["outlier_mask"])

    # Regime parameters are fitted by HMM in main, not by a second GMM.
    regime = None

    # Volume Profile (Patch v3.0: от значимого экстремума ≥2×ATR)
    sig_ext = detect_significant_extremum(df, atr_last, threshold_atr=2.0)
    vp = compute_volume_profile(df, from_idx=sig_ext["idx"])
    vp["sig_extremum"] = sig_ext

    # TF detection
    tf_hours = detect_tf_hours(df["time"])

    # Human time info
    n_bars = len(df)
    period_start = df["time"].iloc[0]
    period_end = df["time"].iloc[-1]

    return {
        "df": df,
        "available_cols": available_cols,
        "returns": base["returns"],
        "clean_returns": base["clean_returns"],
        "outlier_mask": base["outlier_mask"],
        "mu": base["mu"],
        "sigma": base["sigma"],
        "S0": base["S0"],
        "atr": atr,
        "atr_last": atr_last,
        "garch": garch,
        "local_vol_fn": local_vol_fn,
        "regime": regime,
        "vp": vp,
        "tf_hours": tf_hours,
        "n_bars": n_bars,
        "period_start": period_start,
        "period_end": period_end,
    }
