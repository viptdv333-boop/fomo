"""
Математическая модель v2.6.3 — Блок 1.4: 85 фич в 20 группах.

Все индикаторы рассчитываются из OHLCV. Биржевой CVD из свечей не восстанавливается.
"""
import numpy as np
import pandas as pd
from indicators import compute_indicators

from utils import (
    calc_atr, calc_ema, calc_sma, calc_rsi, calc_alma,
    calc_macd, calc_stochastic, calc_obv, calc_mfi, calc_cmf,
    calc_ad, calc_elder_force,
    comparison_sign,candle_pressure,calc_rolling_std,
)


def _safe_col(df: pd.DataFrame, col: str) -> np.ndarray | None:
    """Вернуть колонку как numpy или None."""
    if col in df.columns:
        vals = pd.to_numeric(df[col], errors="coerce").values
        if np.all(np.isnan(vals)):
            return None
        return vals
    return None


def _slope(arr: np.ndarray, window: int) -> np.ndarray:
    """Наклон за window баров."""
    slope = np.full_like(arr, np.nan, dtype=float)
    if window==0:
        slope[~np.isnan(arr)]=0.
    elif len(arr)>window:
        valid=~np.isnan(arr[window:])&~np.isnan(arr[:-window])
        np.subtract(arr[window:],arr[:-window],out=slope[window:],where=valid)
    return slope


def _efficiency_ratio(close: np.ndarray, period: int = 10) -> np.ndarray:
    """Efficiency Ratio."""
    er = np.full_like(close, np.nan, dtype=float)
    for i in range(period, len(close)):
        direction = abs(close[i] - close[i - period])
        volatility = np.sum(np.abs(np.diff(close[i - period:i + 1])))
        er[i] = direction / volatility if volatility > 0 else 0.0
    return er


def _hurst(close: np.ndarray, max_lag: int = 20, *, start_index: int = 100) -> np.ndarray:
    """Hurst exponent (упрощённый R/S метод), скользящий по окну 100."""
    window = 100
    hurst = np.full_like(close, np.nan, dtype=float)
    first=max(window,start_index)
    if first>=len(close):
        return hurst
    returns=np.diff(np.log(close))
    windows=np.lib.stride_tricks.sliding_window_view(returns,window-1)[first-window:len(close)-window]
    # Independent batches limit memory, not history. The reference window is
    # close[i-100:i] (excludes current close), with the SAME subseries endpoints.
    for begin in range(0,len(windows),256):
        batch=windows[begin:begin+256]
        points=[[] for _ in range(len(batch))]
        for lag in range(2,min(max_lag+1,(window-1)//2)):
            count=(window-2)//lag
            segments=np.ascontiguousarray(batch[:,:count*lag].reshape(len(batch),count,lag))
            means=segments.mean(axis=2)
            dev=np.cumsum(segments-means[:,:,None],axis=2)
            ranges=dev.max(axis=2)-dev.min(axis=2)
            std=segments.std(axis=2)
            valid=std>0
            rs=np.divide(ranges,std,out=np.zeros_like(ranges),where=valid)
            averages=rs.mean(axis=1)
            complete=valid.all(axis=1)
            # Exclude zero-variance chunks in exactly the scalar list order,
            # rather than replacing them by zeros in the reduction.
            for row in np.flatnonzero(~complete):
                averages[row]=np.mean(rs[row,valid[row]]) if valid[row].any() else np.nan
            for row in np.flatnonzero(valid.any(axis=1)):
                points[row].append((np.log(lag),np.log(averages[row])))
        for row,values in enumerate(points):
            if len(values)>=3:
                x=np.array([v[0] for v in values]); y=np.array([v[1] for v in values])
                hurst[first+begin+row]=np.polyfit(x,y,1)[0]
            else:
                hurst[first+begin+row]=.5
    return hurst


def _consecutive_dir(close: np.ndarray) -> np.ndarray:
    """Подряд идущих баров в одном направлении (+ вверх, - вниз)."""
    result = np.zeros(len(close))
    for i in range(1, len(close)):
        if close[i] > close[i - 1]:
            result[i] = max(result[i - 1], 0) + 1
        elif close[i] < close[i - 1]:
            result[i] = min(result[i - 1], 0) - 1
    return result


def _adx(high: np.ndarray, low: np.ndarray, close: np.ndarray,
         period: int = 14) -> np.ndarray:
    """ADX indicator."""
    n = len(close)
    plus_dm = np.zeros(n)
    minus_dm = np.zeros(n)
    tr = np.zeros(n)

    for i in range(1, n):
        up = high[i] - high[i - 1]
        down = low[i - 1] - low[i]
        scale=max(abs(high[i]),abs(high[i-1]),abs(low[i]),abs(low[i-1]))
        plus_dm[i] = up if comparison_sign(up-down,scale)>0 and comparison_sign(up,scale)>0 else 0
        minus_dm[i] = down if comparison_sign(down-up,scale)>0 and comparison_sign(down,scale)>0 else 0
        tr[i] = max(high[i] - low[i],
                    abs(high[i] - close[i - 1]),
                    abs(low[i] - close[i - 1]))

    atr_s = calc_ema(tr, period)
    plus_di = np.divide(100*calc_ema(plus_dm,period),atr_s,out=np.zeros(n),where=np.isfinite(atr_s)&(atr_s>0))
    minus_di = np.divide(100*calc_ema(minus_dm,period),atr_s,out=np.zeros(n),where=np.isfinite(atr_s)&(atr_s>0))
    dx = np.divide(100*np.abs(plus_di-minus_di),plus_di+minus_di,out=np.zeros(n),where=(plus_di+minus_di)>0)
    # EMA-сид усреднял бы NaN из warmup-региона DI → весь ADX становился NaN.
    # Обнуляем NaN перед сглаживанием (ранние бары слегка занижены, после
    # прогрева сходится к корректному ADX). Фикс 22.06.2026.
    dx = np.where(np.isnan(dx), 0.0, dx)
    adx = calc_ema(dx, period)
    return adx


def _detect_divergences(close: np.ndarray, rsi: np.ndarray,
                        left: int = 5, right: int = 5):
    """Ручная детекция дивергенций RSI↔цена по свингам (fallback, когда в CSV
    нет готовых колонок Regular/Hidden Bullish/Bearish — наш случай T-Invest).

    Возвращает 4 массива-сигнала (1 на баре подтверждения второго свинга):
        reg_bull, reg_bear, hid_bull, hid_bear
    Правила:
      Regular bull : цена ниже-низ, RSI выше-низ   (разворот вверх)
      Hidden  bull : цена выше-низ, RSI ниже-низ    (продолжение вверх)
      Regular bear : цена выше-пик, RSI ниже-пик    (разворот вниз)
      Hidden  bear : цена ниже-пик, RSI выше-пик     (продолжение вниз)
    """
    n = len(close)
    reg_bull = np.zeros(n); reg_bear = np.zeros(n)
    hid_bull = np.zeros(n); hid_bear = np.zeros(n)
    lows: list[int] = []
    highs: list[int] = []
    for i in range(left, n - right):
        win = close[i - left:i + right + 1]
        if close[i] == win.min():
            lows.append(i)
        if close[i] == win.max():
            highs.append(i)
    for a, b in zip(lows, lows[1:]):
        if np.isnan(rsi[a]) or np.isnan(rsi[b]):
            continue
        price_change=comparison_sign(close[b]-close[a],max(abs(close[b]),abs(close[a])))
        indicator_change=comparison_sign(rsi[b]-rsi[a],100.)
        if price_change<0 and indicator_change>0:
            reg_bull[b + right] = 1
        elif price_change>0 and indicator_change<0:
            hid_bull[b + right] = 1
    for a, b in zip(highs, highs[1:]):
        if np.isnan(rsi[a]) or np.isnan(rsi[b]):
            continue
        price_change=comparison_sign(close[b]-close[a],max(abs(close[b]),abs(close[a])))
        indicator_change=comparison_sign(rsi[b]-rsi[a],100.)
        if price_change>0 and indicator_change<0:
            reg_bear[b + right] = 1
        elif price_change<0 and indicator_change>0:
            hid_bear[b + right] = 1
    return reg_bull, reg_bear, hid_bull, hid_bear


def compute_features(df: pd.DataFrame, atr: np.ndarray, *, last_only=False) -> pd.DataFrame:
    """All 85 features from full history, optionally returning its exact last row.

    last_only skips historical Hurst windows that no last-row feature consumes.
    It does NOT truncate candles or restart recursive indicators on a short tail.
    """
    df = compute_indicators(df)
    o = df["open"].values.astype(float)
    h = df["high"].values.astype(float)
    l = df["low"].values.astype(float)
    c = df["close"].values.astype(float)
    v = df["volume"].values.astype(float)
    n = len(c)

    feat = pd.DataFrame(index=df.index)

    # ── 1. Candle patterns (8) ──
    feat["logreturn"] = np.concatenate([[0], np.log(c[1:] / c[:-1])])
    feat["highlowrange"] = (h - l) / np.where(c == 0, 1e-10, c)
    feat["closeopenrange"] = (c - o) / np.where(c == 0, 1e-10, c)
    body = np.abs(c - o)
    upper_shadow = h - np.maximum(c, o)
    lower_shadow = np.minimum(c, o) - l
    feat["uppershadow"] = upper_shadow / np.where(h - l == 0, 1e-10, h - l)
    feat["lowershadow"] = lower_shadow / np.where(h - l == 0, 1e-10, h - l)
    feat["bodyratio"] = body / np.where(h - l == 0, 1e-10, h - l)
    feat["gap"] = np.concatenate([[0], (o[1:] - c[:-1]) / c[:-1]])
    feat["closeposition"] = (c - l) / np.where(h - l == 0, 1e-10, h - l)

    # ── 2. ALMA multi (6) ──
    alma20 = _safe_col(df, "ALMA 20")
    if alma20 is None:
        alma20 = calc_alma(c, 20)
    alma50 = _safe_col(df, "ALMA 50")
    if alma50 is None:
        alma50 = calc_alma(c, 50)
    alma200 = _safe_col(df, "ALMA 200")
    if alma200 is None:
        alma200 = calc_alma(c, 200)
    feat["closevsalma20"] = (c - alma20) / np.where(alma20 == 0, 1e-10, alma20)
    feat["closevsalma50"] = (c - alma50) / np.where(alma50 == 0, 1e-10, alma50)
    feat["closevsalma200"] = (c - alma200) / np.where(alma200 == 0, 1e-10, alma200)
    feat["almacross2050"] = (alma20 - alma50) / np.where(alma50 == 0, 1e-10, alma50)
    feat["almafan"] = (alma20 - alma200) / np.where(alma200 == 0, 1e-10, alma200)
    feat["alma20slope5"] = _slope(alma20, 5)

    # ── 3. Volatility (5) ──
    feat["volatility5"] = calc_rolling_std(feat["logreturn"].to_numpy(),5)
    feat["volatility20"] = calc_rolling_std(feat["logreturn"].to_numpy(),20)
    atr14_col = _safe_col(df, "ATR")
    if atr14_col is None:
        atr14_col = atr
    feat["atr14"] = atr14_col
    feat["atrratio"] = atr14_col / np.where(c == 0, 1e-10, c)
    vol5 = feat["volatility5"].values
    vol20 = feat["volatility20"].values
    feat["volatilityratio"] = vol5 / np.where(vol20 == 0, 1e-10, vol20)

    # ── 4. VSA (5) ──
    vol_ma = _safe_col(df, "Volume MA")
    if vol_ma is None:
        vol_ma = calc_sma(v, 20)
    feat["volumeratio"] = v / np.where(vol_ma == 0, 1e-10, vol_ma)
    feat["volumechange"] = np.concatenate([[0], np.diff(v) / np.where(v[:-1] == 0, 1e-10, v[:-1])])
    feat["volspread"] = v / np.where(h - l == 0, 1e-10, h - l)
    feat["volumepricetrend"] = v * feat["logreturn"].values
    feat["volumeanomaly"] = (v - vol_ma) / np.where(vol_ma == 0, 1e-10, vol_ma)

    # ── 5. CVD OHLC (8) ──
    cvd_close = _safe_col(df, "CVD (Close)")
    if cvd_close is None:
        # Простая аппроксимация CVD
        cvd_close = np.cumsum(v*candle_pressure(h,l,c))
    feat["cvdclose"] = cvd_close
    feat["cvddelta5"] = _slope(cvd_close, 5)
    feat["cvdslope20"] = _slope(cvd_close, 20)
    # CVD vs price divergence
    cvd_series = pd.Series(cvd_close)
    cvd_min, cvd_max = cvd_series.expanding().min(), cvd_series.expanding().max()
    cvd_norm = ((cvd_series - cvd_min) / (cvd_max - cvd_min).replace(0, np.nan)).fillna(0).to_numpy()
    prices = pd.Series(c)
    c_min, c_max = prices.expanding().min(), prices.expanding().max()
    c_norm = ((prices - c_min) / (c_max - c_min).replace(0, np.nan)).fillna(0).to_numpy()
    feat["cvdvsprice"] = cvd_norm - c_norm

    cvd_open = _safe_col(df, "CVD (Open)")
    cvd_high = _safe_col(df, "CVD (High)")
    cvd_low = _safe_col(df, "CVD (Low)")
    if cvd_open is not None and cvd_high is not None and cvd_low is not None:
        feat["cvdbody"] = np.abs(cvd_close - cvd_open) / np.where(
            cvd_high - cvd_low == 0, 1e-10, cvd_high - cvd_low)
        feat["cvdwickratio"] = ((cvd_high - np.maximum(cvd_close, cvd_open)) +
                                (np.minimum(cvd_close, cvd_open) - cvd_low)) / np.where(
            cvd_high - cvd_low == 0, 1e-10, cvd_high - cvd_low)
        feat["cvdrangevsprice"] = (cvd_high - cvd_low) / np.where(h - l == 0, 1e-10, h - l)
    else:
        feat["cvdbody"] = 0.0
        feat["cvdwickratio"] = 0.0
        feat["cvdrangevsprice"] = 0.0
    feat["cvddirection"] = np.sign(_slope(cvd_close, 1))

    # ── 6. RSI divergences (9) ──
    reg_bull = _safe_col(df, "Regular Bullish")
    reg_bear = _safe_col(df, "Regular Bearish")
    hid_bull = _safe_col(df, "Hidden Bullish")
    hid_bear = _safe_col(df, "Hidden Bearish")
    # Fallback: нет готовых колонок (данные T-Invest = OHLCV) → детектим
    # дивергенции вручную по свингам RSI↔цена. Фикс 22.06.2026.
    if reg_bull is None or reg_bear is None or hid_bull is None or hid_bear is None:
        _rsi_div = _safe_col(df, "RSI")
        if _rsi_div is None:
            _rsi_div = calc_rsi(c, 14)
        _rb, _rbe, _hb, _hbe = _detect_divergences(c, _rsi_div)
        if reg_bull is None:
            reg_bull = _rb
        if reg_bear is None:
            reg_bear = _rbe
        if hid_bull is None:
            hid_bull = _hb
        if hid_bear is None:
            hid_bear = _hbe

    def _bars_since(signal_col):
        if signal_col is None:
            return np.full(n, np.nan)
        result = np.full(n, np.nan)
        last = -999
        for i in range(n):
            if not np.isnan(signal_col[i]) and signal_col[i] != 0:
                last = i
            if last >= 0:
                result[i] = i - last
        return result

    feat["barssincebulldivreg"] = _bars_since(reg_bull)
    feat["barssincebeardivreg"] = _bars_since(reg_bear)
    feat["barssincebulldivhid"] = _bars_since(hid_bull)
    feat["barssincebeardivhid"] = _bars_since(hid_bear)

    bs_bull_reg = feat["barssincebulldivreg"].values
    bs_bear_reg = feat["barssincebeardivreg"].values
    bs_bull_hid = feat["barssincebulldivhid"].values
    bs_bear_hid = feat["barssincebeardivhid"].values

    with np.errstate(invalid="ignore"):
        feat["divbiasreg"] = np.where(
            np.isnan(bs_bull_reg) | np.isnan(bs_bear_reg), 0,
            np.sign(bs_bear_reg - bs_bull_reg))
        feat["divbiashid"] = np.where(
            np.isnan(bs_bull_hid) | np.isnan(bs_bear_hid), 0,
            np.sign(bs_bear_hid - bs_bull_hid))
    feat["divbiascombined"] = feat["divbiasreg"] + feat["divbiashid"]
    feat["hasrecentdivbull"] = np.where(
        np.minimum(np.nan_to_num(bs_bull_reg, nan=np.inf), np.nan_to_num(bs_bull_hid, nan=np.inf)) <= 10, 1, 0)
    feat["hasrecentdivbear"] = np.where(
        np.minimum(np.nan_to_num(bs_bear_reg, nan=np.inf), np.nan_to_num(bs_bear_hid, nan=np.inf)) <= 10, 1, 0)

    # ── 7. Oscillators (6) ──
    rsi_col = _safe_col(df, "RSI")
    if rsi_col is None:
        rsi_col = calc_rsi(c, 14)
    feat["rsi14"] = rsi_col
    feat["rsichange"] = _slope(rsi_col, 1)

    k_col = _safe_col(df, "%K")
    d_col = _safe_col(df, "%D")
    if k_col is None or d_col is None:
        k_col, d_col = calc_stochastic(h, l, c)
    feat["stochk"] = k_col
    feat["stochd"] = d_col
    feat["stochcross"] = k_col - d_col

    roc10 = np.full(n, np.nan)
    for i in range(10, n):
        if c[i - 10] != 0:
            roc10[i] = (c[i] - c[i - 10]) / c[i - 10] * 100
    feat["roc10"] = roc10

    # ── 8. MACD + ADX (5) ──
    macd_col = _safe_col(df, "MACD")
    signal_col = _safe_col(df, "Signal line")
    hist_col = _safe_col(df, "Histogram")
    if macd_col is None or signal_col is None or hist_col is None:
        macd_col, signal_col, hist_col = calc_macd(c)
    feat["macdline"] = macd_col
    feat["macdsignal"] = signal_col
    feat["macdhistogram"] = hist_col
    feat["macdhistslope"] = _slope(hist_col, 3)
    feat["adx14"] = _adx(h, l, c, 14)

    # ── 9. Lags (2) ──
    lr = feat["logreturn"].values
    feat["returnlag1"] = np.concatenate([[0], lr[:-1]])
    feat["returnlag2"] = np.concatenate([[0, 0], lr[:-2]])

    # ── 10. Bollinger (3) ──
    upper_col = _safe_col(df, "Upper")
    basis_col = _safe_col(df, "Basis")
    lower_col = _safe_col(df, "Lower")
    if upper_col is None or basis_col is None or lower_col is None:
        basis_col = calc_sma(c, 20)
        std20 = pd.Series(c).rolling(20).std().values
        upper_col = basis_col + 2 * std20
        lower_col = basis_col - 2 * std20
    bb_width = (upper_col - lower_col) / np.where(basis_col == 0, 1e-10, basis_col)
    bb_pos = (c - lower_col) / np.where(upper_col - lower_col == 0, 1e-10, upper_col - lower_col)
    # Squeeze: BB width percentile < 20 за 100 баров
    bb_squeeze = np.zeros(n)
    for i in range(100, n):
        pctile = np.sum(bb_width[i - 100:i] <= bb_width[i]) / 100
        bb_squeeze[i] = 1.0 if pctile < 0.2 else 0.0
    feat["bbwidth"] = bb_width
    feat["bbposition"] = bb_pos
    feat["bbsqueeze"] = bb_squeeze

    # ── 11. Efficiency + Hurst (2) ──
    feat["efficiencyratio"] = _efficiency_ratio(c, 10)
    feat["hurstexp"] = _hurst(c,start_index=n-1 if last_only else 100)

    # ── 12. OBV + MFI (2) ──
    obv = calc_obv(c, v)
    feat["obvslope5"] = _slope(obv, 5)
    mfi_col = _safe_col(df, "MF")
    if mfi_col is None:
        mfi_col = calc_mfi(h, l, c, v, 14)
    feat["mfi14"] = mfi_col

    # ── 13. Misc (3) ──
    feat["consecutivedir"] = _consecutive_dir(c)
    # Range expansion: текущий range > 1.5× среднего
    avg_range = pd.Series(h - l).rolling(20).mean().values
    feat["rangeexpansion"] = (h - l) / np.where(avg_range == 0, 1e-10, avg_range)
    vwap_col = _safe_col(df, "VWAP")
    if vwap_col is None:
        cum_vol = np.cumsum(v)
        cum_tp_vol = np.cumsum((h + l + c) / 3 * v)
        vwap_col = cum_tp_vol / np.where(cum_vol == 0, 1e-10, cum_vol)
    feat["vwapdev"] = (c - vwap_col) / np.where(atr14_col == 0, 1e-10, atr14_col)

    # ── 14. VWAP (3) ──
    feat["vwapposition"] = (c - vwap_col) / np.where(vwap_col == 0, 1e-10, vwap_col)
    upper_band1 = _safe_col(df, "Upper Band #1")
    lower_band1 = _safe_col(df, "Lower Band #1")
    if upper_band1 is not None and lower_band1 is not None:
        feat["vwapwidth"] = (upper_band1 - lower_band1) / np.where(vwap_col == 0, 1e-10, vwap_col)
    else:
        # Нет колонок Keltner → считаем сами: ширина = (верх−низ)/VWAP, где
        # полосы = EMA20 ± 1.5×ATR10, т.е. ширина = 3×ATR10/VWAP. Фикс 22.06.2026.
        _kc_atr = calc_atr(h, l, c, 10)
        feat["vwapwidth"] = (3.0 * _kc_atr) / np.where(vwap_col == 0, 1e-10, vwap_col)
    feat["closevsvwap"] = comparison_sign(c-vwap_col,np.maximum(np.abs(c),np.abs(vwap_col)))

    # ── 15. Money flow (5) ──
    cmf_col = _safe_col(df, "CMF")
    if cmf_col is None:
        cmf_col = calc_cmf(h, l, c, v, 14)
    feat["cmf14"] = cmf_col
    feat["cmfslope5"] = _slope(cmf_col, 5)
    efi_col = _safe_col(df, "Elder Force Index")
    if efi_col is None:
        efi_col = calc_elder_force(c, v, 13)
    efi_std = pd.Series(efi_col).rolling(50).std().values
    feat["efinorm"] = efi_col / np.where(efi_std == 0, 1e-10, efi_std)
    ad_col = _safe_col(df, "Accumulation/Distribution")
    if ad_col is None:
        ad_col = calc_ad(h, l, c, v)
    feat["adslope10"] = _slope(ad_col, 10)
    feat["efidirection"] = np.sign(efi_col)

    # ── 16. ALMA structure (3) ──
    feat["almaspread2050"] = (alma20 - alma50) / np.where(atr14_col == 0, 1e-10, atr14_col)
    feat["almaspread50200"] = (alma50 - alma200) / np.where(atr14_col == 0, 1e-10, atr14_col)
    # ALMA stack: +1 если 20>50>200, -1 если 20<50<200, 0 иначе
    stack = np.where((alma20 > alma50) & (alma50 > alma200), 1,
                     np.where((alma20 < alma50) & (alma50 < alma200), -1, 0))
    feat["almastack"] = stack

    # ── 17. Keltner (3) ──
    kc_mid = calc_ema(c, 20)
    kc_atr = calc_atr(h, l, c, 10)
    kc_upper = kc_mid + 1.5 * kc_atr
    kc_lower = kc_mid - 1.5 * kc_atr
    feat["kcposition"] = (c - kc_lower) / np.where(kc_upper - kc_lower == 0, 1e-10, kc_upper - kc_lower)
    feat["kcwidth"] = (kc_upper - kc_lower) / np.where(kc_mid == 0, 1e-10, kc_mid)
    # KC vs BB
    feat["kcvsbb"] = np.where(bb_width < feat["kcwidth"].values, 1, 0)

    # ── 18. CVD structure (3) ──
    cvd_mom = _slope(cvd_close, 10)
    feat["cvdmomentum"] = cvd_mom
    price_mom = _slope(c, 10)
    feat["cvdvspricediv"] = np.sign(cvd_mom) - np.sign(price_mom)
    feat["cvdvolumeefficiency"] = np.abs(_slope(cvd_close, 5)) / np.where(
        pd.Series(v).rolling(5).sum().values == 0, 1e-10,
        pd.Series(v).rolling(5).sum().values)

    # ── 19. Stochastic structure (2) ──
    # Zone: 0 = neutral, 1 = overbought, -1 = oversold
    feat["stochzone"] = np.where(k_col > 80, 1, np.where(k_col < 20, -1, 0))
    # Divergence: price makes new high but stoch doesn't
    sb, sr, shb, shr = _detect_divergences(c, k_col)
    feat["stochdivergence"] = sb + shb - sr - shr

    # ── 20. MACD structure (2) ──
    feat["macdzerocross"] = np.concatenate([[0], np.diff(np.sign(macd_col))])
    feat["macdvsprice"] = np.sign(macd_col) - np.sign(feat["logreturn"].values)

    # Names explicitly distinguish candle pressure from unavailable trade delta.
    feat = feat.rename(columns={col: col.replace("cvd", "volume_pressure_")
                                for col in feat.columns if "cvd" in col})
    feat.attrs["cvd_source"] = "unavailable_from_ohlcv"
    feat.attrs["input_contract"] = "OHLCV only"
    return feat.iloc[-1:].copy() if last_only else feat
