"""Coherent OHLCV-only probabilistic forecasting pipeline, v4.0."""
from __future__ import annotations
import argparse
import os
import time
import numpy as np
import pandas as pd
from scipy.stats import norm
from config import MC_NSIMS, FORECAST_HORIZON_HOURS, FORECAST_MAX_BARS, FORECAST_EVENT_THRESHOLD, MODEL_VERSION
from data_prep import prepare_data
from config import HISTORY_MAX_BARS
from indicators import compute_indicators
from features import compute_features
from feature_availability import contiguous_available_suffix
from levels import compute_all_levels, compute_p_touch
from hmm import run_hmm
from mc_garch import detect_jumps, estimate_mean_reversion, simulate_mc_garch, fit_regime_garch, variance_scales, sample_markov_paths
from pde_remizov import solve_pde
from chaos import run_chaos_analysis, compute_chaos_validation
from bayes import run_bayesian_ensemble
from forecast_routes import build_route, build_level_plan
from forecast_itinerary import build_itinerary
from forecast_level_race import level_race
from distributions import normalized_weights, weighted_quantile, endpoint_probabilities
from invalidation import compute_invalidation
from senior_trend import compute_multi_tf_trend
from manipulation import compute_manip_score
from diagnostics import run_diagnostics
from utils import calc_atr, tf_label

def parse_ticker_from_filename(path: str) -> tuple[str, str]:
    """Извлечь тикер и биржу из имени файла."""
    basename = os.path.splitext(os.path.basename(path))[0]
    parts = basename.replace("_", " ").replace("-", " ").split()
    ticker = parts[0] if parts else "UNKNOWN"
    exchange = parts[1] if len(parts) > 1 else "N/A"
    return ticker, exchange


def parse_tf_from_filename(path: str) -> str | None:
    """Извлечь ТФ из имени CSV файла TradingView.

    Форматы:
        BINANCE_BTCUSD, 240.csv → 240 мин → 4H
        NYMEX_NG1!, 60_d2a3e.csv → 60 мин → 1H
        BINANCE_BTCUSD, 15.csv → 15 мин → 15m
        BINANCE_BTCUSD, 1D.csv → 1D
        BINANCE_BTCUSD, 1W.csv → 1W
    """
    import re
    basename = os.path.splitext(os.path.basename(path))[0]

    # Ищем число после запятой: "TICKER, 240" или "TICKER, 60_hash"
    # Число НЕ должно сопровождаться буквой (иначе это ТФ типа "1W", "4H")
    match = re.search(r',\s*(\d+)(?![A-Za-z])', basename)
    if match:
        minutes = int(match.group(1))
        if minutes <= 0:
            return None
        if minutes < 60:
            return f"{minutes}m"
        elif minutes == 60:
            return "1H"
        elif minutes == 120:
            return "2H"
        elif minutes == 240:
            return "4H"
        elif minutes == 480:
            return "8H"
        elif minutes == 720:
            return "12H"
        elif minutes == 1440:
            return "1D"
        elif minutes == 10080:
            return "1W"
        else:
            h = minutes / 60
            if h == int(h):
                return f"{int(h)}H"
            return f"{minutes}m"

    # Ищем текстовый ТФ: "1D", "1W"
    match = re.search(r',\s*(1D|1W|4H|1H)', basename, re.IGNORECASE)
    if match:
        return match.group(1).upper()

    return None



def _completed_higher_candles(df, source_hours, target_hours):
    """Aggregate elapsed bars only; exclude the not-yet-closed higher bar."""
    frame = df.copy()
    frame["time"] = pd.to_datetime(frame["time"])
    groups = frame["time"].dt.floor(f"{int(target_hours)}h")
    higher = frame.groupby(groups, sort=True).agg(
        open=("open", "first"), high=("high", "max"), low=("low", "min"),
        close=("close", "last"), volume=("volume", "sum"))
    higher.index.name = "time"
    higher = higher.reset_index()
    known_through = frame["time"].iloc[-1] + pd.Timedelta(hours=source_hours)
    return higher[higher["time"] + pd.Timedelta(hours=target_hours) <= known_through].reset_index(drop=True)


def _levels_for_timeframes(df, tf_hours, vp, atr_last):
    current = compute_all_levels(df, tf_hours, vp, atr_last)
    by_tf = {tf_label(tf_hours): current}
    from data_prep import compute_volume_profile
    for target in (4.0, 24.0):
        if target <= tf_hours:
            continue
        higher = _completed_higher_candles(df, tf_hours, target)
        if len(higher) < 30:
            continue
        atr = calc_atr(higher.high.to_numpy(), higher.low.to_numpy(), higher.close.to_numpy(), 14)
        profile = compute_volume_profile(higher)
        by_tf[tf_label(target)] = compute_all_levels(higher, target, profile, float(atr[-1]))
    all_levels = []
    for tf, values in by_tf.items():
        all_levels.extend(values["resistances"] + values["supports"])
    return by_tf, all_levels


def resolve_forecast_horizon(tf_hours, requested=None):
    if requested is not None:
        if isinstance(requested, bool) or not isinstance(requested, (int, np.integer)) or requested < 1:
            raise ValueError('Forecast horizon must be a positive integer')
        if requested > FORECAST_MAX_BARS:
            raise ValueError(f'Forecast horizon exceeds {FORECAST_MAX_BARS} bars')
        return int(requested)
    return min(FORECAST_MAX_BARS, max(1, int(round(FORECAST_HORIZON_HOURS / tf_hours))))


def run_pipeline(csv_path: str, tf_override: str = None, on_progress=None, *,
                 forecast_horizon: int | None = None, ensemble_calibration=None,
                 tf_seconds_override: float | None = None) -> dict:
    started = time.time()
    def progress(step, message):
        print(f"  [{step}%] {message}...", flush=True)
        if on_progress:
            on_progress(step, 100, message)

    progress(2, "Свечи OHLCV; внешние индикаторы игнорируются")
    data = prepare_data(csv_path, history_bars=HISTORY_MAX_BARS)
    df = data["df"]
    if len(df) < 200:
        raise ValueError("At least 200 closed candles are required")
    inferred = tf_override or parse_tf_from_filename(csv_path)
    tf_map = {"5m": 5/60, "15m": .25, "30m": .5, "1H": 1, "2H": 2, "4H": 4,
              "8H": 8, "12H": 12, "1D": 24, "1W": 168}
    if inferred and inferred not in tf_map:
        raise ValueError(f"Unsupported timeframe override: {inferred}")
    tf_hours = tf_map.get(inferred, data["tf_hours"])
    if tf_seconds_override is not None:
        if not np.isfinite(tf_seconds_override) or tf_seconds_override <= 0:
            raise ValueError("Invalid chart timeframe")
        tf_hours = float(tf_seconds_override) / 3600
    horizon = resolve_forecast_horizon(tf_hours, forecast_horizon)
    close, high, low, volume = (df[col].to_numpy(dtype=float)
                                for col in ("close", "high", "low", "volume"))
    S0 = float(close[-1])
    progress(8, "Самостоятельный расчёт индикаторов")
    indicators = compute_indicators(df)
    features = compute_features(df, data["atr"])
    model_features, feature_status = contiguous_available_suffix(features)
    if not feature_status['available']:
        raise ValueError(
            'Недостаточно непрерывных наблюдений после прогрева индикаторов: '
            f"{feature_status['contiguous_available_rows']} из необходимых "
            f"{feature_status['minimum_rows']}. Загрузите больше закрытых свечей "
            '(не менее 250 при полной истории объёма).')
    model_returns = data['returns'][feature_status['start_position']:]
    progress(18, "Сильные фрактальные уровни по алгоритму терминала")
    levels_by_tf, raw_levels = _levels_for_timeframes(df, tf_hours, data["vp"], data["atr_last"])

    progress(25, "HMM: режимы, переходы, общий горизонт")
    hmm = run_hmm(model_features.to_numpy(dtype=float), model_returns, S0, horizon=horizon,
                  levels=[level["price"] for level in raw_levels], atr_last=data["atr_last"])
    hmm['input_observations'] = feature_status
    if hmm["backend"] == "insufficient_data_fallback":
        raise ValueError("HMM has insufficient informative observations")
    regime = hmm["regime_model"]
    hmm['predictive_paths'] = sample_markov_paths(regime, S0, horizon)
    hmm['path'] = np.median(hmm['predictive_paths'][:, 1:], axis=0).tolist()
    hmm['path_kind'] = 'median of full HMM predictive distribution'
    hmm['moment_target'] = hmm['target']
    hmm['target'] = hmm['S_final'] = hmm['S_snapped'] = hmm['path'][-1]
    hmm['targets'] = {'T1':hmm['path'][max(0,horizon//3-1)],
                      'T2':hmm['path'][max(0,2*horizon//3-1)],'T3':hmm['path'][-1]}
    hmm['corridor'] = dict(zip(('lower','upper'), np.quantile(hmm['predictive_paths'][:,-1],[.1,.9]).tolist()),
                           coverage=.8,kind='empirical HMM predictive quantiles')
    jump = detect_jumps(data["returns"], data["sigma"])
    garch = fit_regime_garch(model_returns, regime, jump["threshold"])
    theta = estimate_mean_reversion(close, data["vp"]["POC"])
    progress(38, "10 000 траекторий: переходы HMM, GARCH, скачки")
    mc = simulate_mc_garch(S0, data["mu"], garch, jump, theta, data["vp"]["POC"], regime, horizon)

    progress(50, "Консервативное прямое уравнение Фоккера–Планка")
    expected_variance = []
    base_variance = float(garch["sigma2_last"])
    scales = variance_scales(regime)
    for step in hmm["projections"]:
        base_variance = garch["omega"] + (garch["alpha"] + garch["beta"]) * base_variance
        expected_variance.append(float(base_variance * (np.asarray(step["pi"]) @ scales)))
    pde = solve_pde(S0, data["mu"], data["local_vol_fn"], horizon,
                    levels=[level["price"] for level in raw_levels], atr_last=data["atr_last"],
                    sigma_bar=data["sigma"], tf_hours=tf_hours, log_drift=True,
                    drift_schedule=[p["mu_eff"] for p in hmm["projections"]],
                    variance_schedule=expected_variance, theta_mr=theta, poc=data["vp"]["POC"])
    progress(63, "Фазовые аналоги: относительные движения, без сдвига индексов")
    chaos = run_chaos_analysis(data["returns"], close, horizon)
    chaos["validation_v3_1"] = compute_chaos_validation(chaos, hmm["current_regime"], S0)
    progress(70, "Диагностика структуры и аномалий")
    multi_tf = compute_multi_tf_trend(df, tf_hours, data["atr_last"], threshold_pct=5.0)
    manip = compute_manip_score(high, low, close, volume, data["atr"], df=indicators,
                                atr_last=data["atr_last"], vp=data["vp"],
                                levels=[level["price"] for level in raw_levels])
    calibration = []
    for record in ensemble_calibration or []:
        if int(record["horizon"]) != horizon:
            continue
        if pd.Timestamp(record["observed_through"]) > pd.Timestamp(data["period_end"]):
            raise ValueError("Ensemble calibration contains future outcomes")
        calibration.append(record)

    progress(80, "Смесь распределений без удвоения зависимых доказательств")
    bayes = run_bayesian_ensemble(mc["scenarios"], data["returns"], close, horizon,
                                  chaos["forecast"].get("on_orbit", False), manip["manip_score"],
                                  mc_result=mc, hmm_result=hmm, chaos_result=chaos, calibration=calibration)
    predictive_paths = bayes['paths']
    weights = normalized_weights(len(predictive_paths), bayes["path_weights"])
    probability = endpoint_probabilities(predictive_paths[:, -1], S0, FORECAST_EVENT_THRESHOLD, weights)
    labels = ("UP", "DOWN", "FLAT")
    direction = labels[int(np.argmax([probability["p_up"], probability["p_down"], probability["p_flat"]]))]
    # One direction owns both the target ladder and its structural cancellation.
    invalidation = compute_invalidation([], S0, levels=raw_levels, atr_last=data["atr_last"],
                                        hmm_corridor=hmm["corridor"], direction_override=direction,
                                        high=high, low=low)
    progress(88, "Вероятности целей до отмены сценария и сроки первого касания")
    levels = compute_p_touch(predictive_paths, raw_levels, S0, tf_hours, data["atr_last"],
                              path_weights=weights, invalidation=invalidation)
    route = build_route(levels, S0, direction)
    quantiles = np.asarray([weighted_quantile(predictive_paths[:, bar], [.1, .5, .9], weights)
                            for bar in range(horizon + 1)])
    itinerary = build_itinerary(predictive_paths, levels, S0, tf_hours, data['atr_last'],
                                path_weights=weights, median_path=quantiles[:, 1], direction=direction)
    itinerary['target_ladder'] = route
    itinerary['level_plan'] = build_level_plan(levels, S0, direction)
    model_probs = dict(bayes["component_events"])
    model_probs["REM"] = endpoint_probabilities(pde["price_grid"], S0, FORECAST_EVENT_THRESHOLD,
                                                pde["probability_mass"])
    model_probs["ENSEMBLE"] = probability
    progress(98, "Диагностика и итог")
    diagnostic = run_diagnostics(mc["finals"], jump)
    warnings = []
    if not garch["converged"]:
        warnings.append("GARCH fallback: " + str(garch.get("error")))
    if hmm.get("fallback_reason"):
        warnings.append("HMM fallback: " + hmm["fallback_reason"])
    if pde["domain_boundary_mass"] > .01:
        warnings.append("PDE domain has material boundary mass")
    weights_metadata = {key: value for key, value in bayes.items() if key not in ('paths', 'path_weights')}
    hmm.pop('predictive_paths')
    result = {
        "model_version": MODEL_VERSION, "ticker": parse_ticker_from_filename(csv_path)[0],
        "exchange": parse_ticker_from_filename(csv_path)[1], "tf_hours": tf_hours,
        "tf_override": inferred, "S0": S0, "mu": data["mu"], "sigma": data["sigma"],
        "atr_last": data["atr_last"], "garch": garch, "vp": data["vp"],
        "n_bars": len(df), "history_bars_limit": HISTORY_MAX_BARS,
        "period_start": str(data["period_start"]),
        "period_end": str(data["period_end"]), "mc_nsims": MC_NSIMS,
        "forecast_horizon": horizon, "horizon_basis": "explicit common forecast window",
        "mc": mc, "pde": pde, "chaos": chaos, "hmm": hmm, "levels": levels,
        "levels_by_tf": levels_by_tf, "route": itinerary,
        "manipulation": manip, "bayes": weights_metadata, "bayesian_route": route,
        "invalidation": invalidation, "diagnostics": diagnostic, "model_probs": model_probs,
        "forecast": {"P10": quantiles[:, 0].tolist(), "median_path": quantiles[:, 1].tolist(),
                     "P90": quantiles[:, 2].tolist(), "path_weights": weights,
                     "probabilities": probability, "direction": direction,
                     "origin": S0, "horizon": horizon,
                     "trajectory_count": len(predictive_paths),
                     "probability_kind": "model distribution, not empirically calibrated"},
        "senior_trend": multi_tf["current"], "multi_tf_trend": multi_tf,
        "direction_reconciled": {"chosen_direction": direction, "source": "predictive_distribution",
                                 "reason": "Same forecast direction for route and cancellation; ZigZag is context"},
        "racing": {"conf_total": None, "reason": "No fabricated combined success probability",
                   "level_race": level_race(predictive_paths, levels, S0, weights)},
        "input_contract": {"columns": ["time","open","high","low","close","volume"],
                           "external_indicators_used": False, "cvd_source": "unavailable_from_ohlcv",
                           "volume_pressure": "candle-based proxy, not trade CVD", "pivots": False},
        "features_count": len(model_features.columns),
        "feature_availability": feature_status,
        "indicator_summary": {key: (float(values.iloc[-1]) if np.isfinite(values.iloc[-1]) else None)
                              for key, values in indicators.items() if key not in df.columns},
        "warnings": warnings, "elapsed_sec": time.time() - started,
    }
    progress(100, "Готово")
    return result


def main():
    from report import format_report
    parser = argparse.ArgumentParser(description="OHLCV-only mathematical forecast")
    parser.add_argument("--csv", required=True)
    parser.add_argument("--tf")
    parser.add_argument("--horizon", type=int, help="Explicit common horizon in bars")
    args = parser.parse_args()
    result = run_pipeline(args.csv, args.tf, forecast_horizon=args.horizon)
    print(format_report(result))


if __name__ == "__main__":
    main()
