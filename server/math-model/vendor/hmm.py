"""Regime inference and fixed-horizon Markov return forecasts.

State confidence describes state assignment, never the probability of a
profitable forecast. Cumulative moments include within-state variance and
serial dependence introduced by the transition matrix.
"""
from __future__ import annotations
import numpy as np
from sklearn.decomposition import PCA
from sklearn.mixture import GaussianMixture
from scipy.stats import norm
from utils import robust_standardize, snap_to_level
from config import HMM_N_COMPONENTS, HMM_PCA_COMPONENTS, HMM_N_INIT, RANDOM_STATE

try:
    from stable_gaussian_hmm import FlooredGaussianHMM as _GaussianHMM
    _HMM_AVAILABLE = True
except ImportError:
    _GaussianHMM = None
    _HMM_AVAILABLE = False

HMM_ENTRY_CONFIDENCE_THRESHOLD = 0.6
HMM_NATURAL_HORIZON_MAX = 200  # compatibility default, not an inferred cycle


def _transition_matrix(states, n_comp):
    matrix = np.ones((n_comp, n_comp), dtype=float)
    np.add.at(matrix, (states[:-1], states[1:]), 1.0)
    return matrix / matrix.sum(axis=1, keepdims=True)


def _fit_hmm(features_clean, n_components, n_init, *, lengths=None):
    if lengths is not None:
        lengths = list(lengths)
        if (not lengths or any(isinstance(n,bool) or not isinstance(n,(int,np.integer)) or n<1 for n in lengths)
                or sum(lengths)!=len(features_clean)):
            raise ValueError('HMM sequence lengths must partition the observations')
    sequence_args = {} if lengths is None else dict(lengths=lengths)
    # 28.10.2026: zero/small MAD could amplify sparse indicator spikes by many
    # orders of magnitude. Bound FEATURES, not prices/returns, so PCA and full
    # covariance HMM cannot devote whole states to one numerical spike.
    standardized = np.clip(robust_standardize(features_clean),-8.,8.)
    components = min(HMM_PCA_COMPONENTS, standardized.shape[1], len(standardized))
    pca = PCA(n_components=components, whiten=True, random_state=RANDOM_STATE)
    transformed = pca.fit_transform(standardized)
    count = min(n_components, len(transformed))
    error = None
    if _HMM_AVAILABLE:
        best, best_score = None, -np.inf
        for attempt in range(n_init):
            try:
                model = _GaussianHMM(n_components=count, covariance_type="full",
                                     n_iter=200, tol=1e-4, min_covar=1e-3,
                                     covars_prior=0.,covars_weight=0.,
                                     random_state=RANDOM_STATE + attempt)
                model.fit(transformed,**sequence_args)
                score = float(model.score(transformed,**sequence_args))
                history = list(model.monitor_.history)
                if not np.isfinite(score) or (len(history) > 1 and history[-1] < history[-2] - model.tol):
                    raise ValueError("HMM likelihood decreased; fit rejected")
                if history and score < history[-1]-model.tol:
                    raise ValueError('HMM final M-step decreased likelihood; fit rejected')
                if np.linalg.eigvalsh(model.covars_).min() < model.min_covar*(1-1e-7):
                    raise ValueError('HMM covariance floor violated')
                states = model.predict(transformed,**sequence_args)
                if np.bincount(states, minlength=count).min() < 5:
                    raise ValueError("HMM contains an unsupported state")
                if score > best_score:
                    best, best_score = (model, states), score
            except Exception as exc:
                error = str(exc)
        if best is not None:
            model, states = best
            model.forecast_backend_ = "GaussianHMM"
            model.forecast_preprocessing_='bounded robust features +/-8; whitened PCA; full-covariance constrained ML floor 0.001'
            return pca, model, transformed, states, components
    model = GaussianMixture(n_components=count, covariance_type="full",
                            n_init=n_init, random_state=RANDOM_STATE)
    model.fit(transformed)
    model.forecast_backend_ = "GMM frequency-transition fallback"
    model.forecast_fallback_reason_ = error or "hmmlearn unavailable"
    return pca, model, transformed, model.predict(transformed), components


def _classify_regimes(states, returns_clean, n_comp):
    means, sigmas = {}, {}
    for k in range(n_comp):
        values = returns_clean[states == k]
        means[k] = float(values.mean()) if len(values) else 0.0
        sigmas[k] = float(values.std()) if len(values) else float(returns_clean.std())
    ordered = sorted(range(n_comp), key=lambda k: means[k])
    names = {k: f"STATE_{k}" for k in range(n_comp)}
    if n_comp == 1:
        names[ordered[0]] = "NEUTRAL"
    else:
        names[ordered[0]], names[ordered[-1]] = "BEAR", "BULL"
        for k in ordered[1:-1]:
            names[k] = "NEUTRAL"
    return names, means, sigmas


def project_regimes(initial, transition, means, sigmas, horizon):
    """Exact first two moments of additive Gaussian Markov-state returns."""
    probability = np.asarray(initial, dtype=float)
    probability = probability / probability.sum()
    matrix = np.asarray(transition, dtype=float)
    mu = np.asarray(means, dtype=float)
    sigma = np.asarray(sigmas, dtype=float)
    first = np.zeros_like(probability)
    second = np.zeros_like(probability)
    result = []
    for h in range(1, int(horizon) + 1):
        prior_first = first @ matrix
        probability = probability @ matrix
        first = prior_first + probability * mu
        second = (second @ matrix + 2 * mu * prior_first
                  + probability * (sigma * sigma + mu * mu))
        mean = float(first.sum())
        variance = max(float(second.sum()) - mean * mean, 0.0)
        step_mean = float(probability @ mu)
        step_var = max(float(probability @ (sigma * sigma + mu * mu)) - step_mean ** 2, 0.0)
        result.append({"h": h, "pi": probability.tolist(), "mu_eff": step_mean,
                       "sigma_eff": float(np.sqrt(step_var)),
                       "cumulative_mean": mean, "cumulative_variance": variance,
                       "dominant_idx": int(probability.argmax())})
    return result


def _natural_horizon(pi_T, A, mu_ret, regime_names, max_steps=200, sigma_ret=None):
    """Compatibility wrapper: explicit projection horizon; no modal-cycle rule."""
    sigmas = sigma_ret or {}
    n = len(pi_T)
    projections = project_regimes(pi_T, A, [mu_ret.get(k, 0) for k in range(n)],
                                  [sigmas.get(k, 0) for k in range(n)], max_steps)
    return len(projections), projections


def _entry_confidence(probabilities):
    n = len(probabilities)
    if n <= 1:
        return 0.0, False
    entropy = -float(np.sum(probabilities * np.log(probabilities + 1e-15)))
    score = float(np.max(probabilities) * max(0.0, 1 - entropy / np.log(n)))
    return score, score >= HMM_ENTRY_CONFIDENCE_THRESHOLD


def _bayes_corridor(S0, projections):
    if not projections:
        return S0, S0, S0
    final = projections[-1]
    mean = final["cumulative_mean"]
    std = np.sqrt(final["cumulative_variance"])
    q = float(norm.ppf(0.90))
    return (float(S0 * np.exp(mean)), float(S0 * np.exp(mean - q * std)),
            float(S0 * np.exp(mean + q * std)))


def run_hmm(features, returns, S0, horizon=None, levels=None, atr_last=0.0,
            close=None, feature_names=None):
    horizon = int(horizon if horizon is not None else 20)
    if horizon < 1:
        raise ValueError("Horizon must be positive")
    values = np.asarray(features, dtype=float)
    returns = np.asarray(returns, dtype=float)
    if values.ndim != 2 or returns.ndim != 1:
        raise ValueError('HMM expects a feature matrix and a one-dimensional return history')
    if len(values) != len(returns):
        raise ValueError("Features/returns must refer to the same candles")
    if not np.isfinite(values).all() or not np.isfinite(returns).all():
        raise ValueError('HMM requires finite observations; unknown indicators must not become zero')
    if len(values) < 50:
        return _fallback(S0, horizon)
    values = values[:, np.var(values, axis=0) > 1e-12]
    if values.shape[1] < 3:
        return _fallback(S0, horizon)
    pca, model, transformed, states, n_pca = _fit_hmm(values, HMM_N_COMPONENTS, HMM_N_INIT)
    # Last posterior of the ENTIRE observed sequence. A one-row predict_proba
    # would reinitialize the chain from its start probabilities.
    probabilities = model.predict_proba(transformed)
    initial = probabilities[-1]
    matrix = np.asarray(model.transmat_) if hasattr(model, "transmat_") else _transition_matrix(states, model.n_components)
    names, mu, sigma = _classify_regimes(states, returns, model.n_components)
    projections = project_regimes(initial, matrix, list(mu.values()), list(sigma.values()), horizon)
    path = [float(S0 * np.exp(p["cumulative_mean"])) for p in projections]
    target, lower, upper = _bayes_corridor(S0, projections)
    score, passes = _entry_confidence(initial)
    current = int(initial.argmax())
    regime = {
        "initial": initial.tolist(), "transition": matrix.tolist(),
        "means": list(mu.values()), "sigmas": list(sigma.values()),
        "states": states.tolist(), "names": {str(k): v for k, v in names.items()},
    }
    return {
        "current_state": current, "current_regime": names[current],
        "pi_T": initial.tolist(), "pi_current": initial.tolist(),
        "pi_horizon": projections[-1]["pi"], "transition_matrix": matrix.tolist(),
        "mu_ret": {names[k]: mu[k] for k in mu}, "sigma_ret": {names[k]: sigma[k] for k in sigma},
        "horizon_natural": horizon, "horizon_basis": "explicit common forecast window",
        "target": target, "S_final": target,
        "S_snapped": snap_to_level(target, levels, 0.5 * atr_last) if levels and atr_last else target,
        "corridor": {"lower": lower, "upper": upper, "coverage": 0.80,
                     "kind": "moment-matched lognormal approximation"},
        "targets": {"T1": path[max(0, horizon // 3 - 1)],
                    "T2": path[max(0, 2 * horizon // 3 - 1)], "T3": path[-1]},
        "path": path, "path_kind": "exp(expected cumulative log return)",
        "regime_at_step": [names[p["dominant_idx"]] for p in projections],
        "projections": projections, "conf_hmm": score, "confidence_pass": passes,
        "confidence_kind": "state_assignment_score_not_forecast_success_probability",
        "pca_explained_variance": pca.explained_variance_ratio_.tolist(),
        "n_pca_used": n_pca, "k_adaptive_fallback": None,
        "backend": model.forecast_backend_,
        "fallback_reason": getattr(model, "forecast_fallback_reason_", None),
        "preprocessing": getattr(model,'forecast_preprocessing_','bounded robust features +/-8; whitened PCA'),
        "regime_model": regime, "spec_version": "v4.0",
    }


def _fallback(S0, horizon):
    regime = {"initial": [1.0], "transition": [[1.0]], "means": [0.0],
              "sigmas": [0.01], "states": [], "names": {"0": "NEUTRAL"}}
    projections = project_regimes([1.0], [[1.0]], [0.0], [0.01], horizon)
    target, lower, upper = _bayes_corridor(S0, projections)
    return {
        "current_state": 0, "current_regime": "NEUTRAL", "pi_T": [1.0],
        "pi_current": [1.0], "pi_horizon": [1.0], "transition_matrix": [[1.0]],
        "mu_ret": {"NEUTRAL": 0.0}, "sigma_ret": {"NEUTRAL": 0.01},
        "horizon_natural": horizon, "horizon_basis": "explicit common forecast window",
        "target": target, "S_final": target, "S_snapped": target,
        "corridor": {"lower": lower, "upper": upper},
        "targets": {"T3": target}, "path": [S0] * horizon,
        "regime_at_step": ["NEUTRAL"] * horizon, "projections": projections,
        "conf_hmm": 0.0, "confidence_pass": False, "regime_model": regime,
        "backend": "insufficient_data_fallback", "fallback_reason": "Not enough informative features",
        "pca_explained_variance": [], "n_pca_used": 0, "k_adaptive_fallback": None,
        "spec_version": "v4.0",
    }
