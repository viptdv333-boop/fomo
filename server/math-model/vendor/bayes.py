"""Coherent mixture of predictive distributions.

The inputs share market data and are dependent. Their distributions are mixed,
not multiplied as independent evidence. Historical weights require actual
out-of-sample forecast records; no EMA surrogate or in-sample accuracy is used.
"""
import numpy as np
from scipy.stats import norm
from scipy.optimize import minimize
from config import BAYES_OGY_BOOST_STRENGTH, BAYES_OGY_BOOST_BOUNDS
from ensemble import compute_dynamic_weights, detect_market_regime
from distributions import normalized_weights, endpoint_probabilities

DEFAULT_MIXTURE_WEIGHTS = {"MC": .60, "HMM": .25, "OGY": .05}


def calibrate_prior(mc_scenarios):
    return normalized_weights(len(mc_scenarios), [s["share"] for s in mc_scenarios])


def compute_likelihood(returns, mc_scenarios, close, horizon):
    """No fabricated historical validation: absence of OOF evidence is neutral."""
    return np.ones(len(mc_scenarios))


def compute_adaptive_weights(engines, chaos_on_orbit, predictability=0.0,
                             adx=None, volatility=None):
    """Legacy diagnostic weights, kept for callers; not used to claim calibration."""
    regime = detect_market_regime(adx, volatility) if adx is not None and volatility is not None else "trending"
    weights = compute_dynamic_weights(engines, regime)
    boost = np.clip(1 + BAYES_OGY_BOOST_STRENGTH * predictability * (1 if chaos_on_orbit else -1),
                    *BAYES_OGY_BOOST_BOUNDS)
    weights["OGY"] *= boost
    return {name: value / sum(weights.values()) for name, value in weights.items()}


def compute_posterior(prior, likelihood, weights, engine_likelihoods=None):
    """Bayes helper for genuinely independent likelihoods, not pipeline combination."""
    numerator = np.asarray(prior, dtype=float).copy()
    if engine_likelihoods is None:
        numerator *= likelihood
    else:
        for name, values in engine_likelihoods.items():
            numerator *= np.maximum(values, 1e-12) ** weights.get(name, 0.0)
    return normalized_weights(len(numerator), numerator)


def fit_mixture_weights(records, components):
    """Fit nonnegative weights on completed, out-of-sample origin forecasts."""
    usable = [r for r in records if all(c in r["component_probabilities"] for c in components)]
    if len(usable) < 20:
        return None
    probability = np.asarray([[r["component_probabilities"][c][r["outcome_idx"]]
                               for c in components] for r in usable])
    def loss(weights):
        return -float(np.log(np.maximum(probability @ weights, 1e-12)).mean())
    fitted = minimize(loss, np.full(len(components), 1 / len(components)),
                      bounds=[(0, 1)] * len(components),
                      constraints=[{"type": "eq", "fun": lambda w: w.sum() - 1}],
                      method="SLSQP")
    if not fitted.success:
        raise RuntimeError(f"OOF weight fit failed: {fitted.message}")
    return {name: float(weight) for name, weight in zip(components, normalized_weights(len(components), fitted.x))}


def component_event_probabilities(mc_result, hmm_result, chaos_result, S0, threshold=.003):
    """All methods estimate the SAME terminal event at the SAME horizon."""
    result = {"MC": endpoint_probabilities(mc_result["finals"], S0, threshold)}
    hmm_paths = np.asarray(hmm_result['predictive_paths'])
    result['HMM'] = endpoint_probabilities(hmm_paths[:, -1], S0, threshold)
    analog = chaos_result.get("forecast", {})
    paths = np.asarray(analog.get("paths", []), dtype=float)
    if paths.ndim == 2 and paths.shape[1] == len(mc_result["median_path"]):
        result["OGY"] = endpoint_probabilities(paths[:, -1], S0, threshold, analog.get("weights"))
    return result


def run_bayesian_ensemble(mc_scenarios, returns, close, horizon, chaos_on_orbit,
                          manip_score, predictability=0.0, *, mc_result=None,
                          hmm_result=None, chaos_result=None, calibration=None, weights=None):
    """Distribution-mixture implementation; function name retained for API compatibility."""
    prior = calibrate_prior(mc_scenarios)
    if mc_result is None or hmm_result is None:
        best = int(prior.argmax())
        return {"prior": prior.tolist(), "likelihood": np.ones(len(prior)).tolist(),
                "posterior": prior.tolist(), "weights": {"MC": 1.0},
                "best_scenario_idx": best, "best_scenario": mc_scenarios[best],
                "weight_basis": "MC only; no component forecasts supplied"}
    S0 = float(close[-1])
    bounds = np.asarray(mc_result["scenario_bounds"])
    component_paths = {'MC': np.asarray(mc_result['paths']),
                       'HMM': np.asarray(hmm_result['predictive_paths'])}
    local_weights = {name: normalized_weights(len(paths)) for name, paths in component_paths.items()}
    analog = (chaos_result or {}).get("forecast", {})
    analog_paths = np.asarray(analog.get("paths", []), dtype=float)
    if analog_paths.ndim == 2 and analog_paths.shape[1] == horizon + 1:
        analog_weights = normalized_weights(len(analog_paths), analog.get("weights"))
        analog_bins = np.searchsorted(bounds, analog_paths[:, -1])
        component_paths['OGY'] = analog_paths
        local_weights['OGY'] = analog_weights
    components = {name: np.bincount(np.searchsorted(bounds, paths[:, -1]),
                                     weights=local_weights[name], minlength=len(prior))
                  for name, paths in component_paths.items()}
    learned = fit_mixture_weights(calibration or [], list(components)) if calibration else None
    configured = weights if weights is not None else (learned or DEFAULT_MIXTURE_WEIGHTS)
    vector = normalized_weights(len(components), [configured.get(name, 0.0) for name in components])
    selected = dict(zip(components, vector.tolist()))
    posterior = sum(selected[name] * probabilities for name, probabilities in components.items())
    posterior = normalized_weights(len(posterior), posterior)
    # Mix ACTUAL trajectories, preserving each component's conditional path
    # distribution instead of projecting everything onto three MC clusters.
    paths = np.concatenate(list(component_paths.values()), axis=0)
    path_weights = np.concatenate([selected[name] * local_weights[name] for name in component_paths])
    best = int(posterior.argmax())
    return {
        "prior": prior.tolist(), "likelihood": np.ones(len(prior)).tolist(),
        "posterior": posterior.tolist(), "weights": selected,
        "component_scenario_probabilities": {name: values.tolist() for name, values in components.items()},
        "component_events": component_event_probabilities(mc_result, hmm_result, chaos_result or {}, S0),
        "paths": paths, "path_weights": path_weights, "best_scenario_idx": best,
        "component_path_counts": {name: len(values) for name, values in component_paths.items()},
        "best_scenario": mc_scenarios[best], "combination": "dependent-model distribution mixture",
        "weight_basis": "completed OOF log-score fit" if learned and weights is None else "configured mixture prior",
        "oof_records": len(calibration or []),
        "probability_calibrated": False,
        "probability_kind": "model_distribution; empirical calibration must be measured on held-out origins",
        "manipulation_use": "diagnostic only; no invented flat-probability boost",
    }
