"""Markov-regime-conditioned Monte Carlo with GARCH, jumps and mean reversion."""
import numpy as np
from sklearn.cluster import KMeans
from config import MC_NSIMS, MC_SEED, MC_JUMP_SIGMA_MULT, MC_JUMP_MIN_THRESHOLD, MC_CLUSTERS, RANDOM_STATE


def detect_jumps(returns, sigma):
    threshold = max(MC_JUMP_SIGMA_MULT * sigma, MC_JUMP_MIN_THRESHOLD)
    jumps = np.asarray(returns)[np.abs(returns) > threshold]
    return {"lambda_jump": float(len(jumps) / max(len(returns), 1)),
            "mu_jump": float(jumps.mean()) if len(jumps) else 0.0,
            "sigma_jump": float(min(jumps.std(), 0.20)) if len(jumps) else 0.0,
            "threshold": threshold, "n_jumps": len(jumps)}


def estimate_mean_reversion(close, poc):
    if len(close) < 10:
        return 0.0
    distance = poc - np.asarray(close[:-1])
    denominator = float(distance @ distance)
    if denominator <= 1e-15:
        return 0.0
    return float(np.clip((distance @ np.diff(close)) / denominator, 0.0, 1.0))


def variance_scales(regime):
    sigmas = np.asarray(regime["sigmas"], dtype=float)
    states = np.asarray(regime.get("states", []), dtype=int)
    weights = np.bincount(states, minlength=len(sigmas)) if len(states) else np.ones(len(sigmas))
    base = max(float(np.average(sigmas * sigmas, weights=weights)), 1e-12)
    return np.maximum(sigmas * sigmas / base, 1e-6)


def fit_regime_garch(returns, regime, jump_threshold=None):
    """Fit one base volatility process to aligned state-standardized residuals."""
    from data_prep import calibrate_garch
    values = np.asarray(returns, dtype=float)
    states = np.asarray(regime.get("states", []), dtype=int)
    means = np.asarray(regime["means"])
    scales = variance_scales(regime)
    if len(states) != len(values):
        raise ValueError("HMM state history must align with return history")
    residuals = (values - means[states]) / np.sqrt(scales[states])
    keep = np.ones(len(values), dtype=bool)
    keep[0] = False
    if jump_threshold is not None:
        keep &= np.abs(values) <= jump_threshold
    garch = calibrate_garch(residuals[keep])
    garch["epsilon_last"] = float(residuals[-1])
    garch["basis"] = "HMM-state standardized residuals; jumps excluded"
    return garch


def _sample_states(rng, probabilities, size):
    return np.searchsorted(np.cumsum(probabilities), rng.random_sample(size), side="right")


def sample_markov_paths(regime, S0, horizon, n_sims=5000, seed=43):
    """Pure HMM Gaussian-return trajectories, on the same bar time axis as MC."""
    rng = np.random.RandomState(seed)
    initial = np.asarray(regime['initial'], dtype=float)
    matrix = np.asarray(regime['transition'], dtype=float)
    means, sigmas = np.asarray(regime['means']), np.asarray(regime['sigmas'])
    state = _sample_states(rng, initial, n_sims)
    paths = np.empty((n_sims, horizon + 1))
    paths[:, 0] = S0
    for t in range(1, horizon + 1):
        state = np.minimum(np.sum(rng.rand(n_sims, 1) >= np.cumsum(matrix[state], axis=1), axis=1), len(initial)-1)
        paths[:, t] = paths[:, t-1] * np.exp(means[state] + sigmas[state] * rng.randn(n_sims))
    return paths


def simulate_mc_garch(S0, mu, garch, jump, theta_mr, poc, regime, horizon, *,
                      n_sims=None, seed=MC_SEED):
    """The same HMM states and transitions drive every simulated trajectory.

    HMM means are log-return means: no extra -sigma^2/2 is subtracted.
    The jump mean is compensated to avoid counting it twice in the drift.
    """
    if horizon < 1:
        raise ValueError("Horizon must be positive")
    rng = np.random.RandomState(seed)
    count = int(n_sims or MC_NSIMS)
    initial = np.asarray(regime["initial"], dtype=float)
    matrix = np.asarray(regime["transition"], dtype=float)
    means = np.asarray(regime["means"], dtype=float)
    scales = variance_scales(regime)
    if matrix.shape != (len(initial), len(initial)) or not np.allclose(matrix.sum(axis=1), 1):
        raise ValueError("Invalid HMM transition matrix")
    state = _sample_states(rng, initial, count)
    sigma2 = np.full(count, float(garch["sigma2_last"]))
    previous_error = np.full(count, float(garch.get("epsilon_last", 0.0)))
    paths = np.empty((count, horizon + 1))
    paths[:, 0] = S0
    regime_probabilities = []
    for t in range(1, horizon + 1):
        u = rng.random_sample(count)
        state = np.sum(u[:, None] >= np.cumsum(matrix[state], axis=1), axis=1)
        state = np.minimum(state, len(initial) - 1)
        sigma2 = garch["omega"] + garch["alpha"] * previous_error ** 2 + garch["beta"] * sigma2
        sigma2 = np.maximum(sigma2, 1e-12)
        base_error = np.sqrt(sigma2) * rng.standard_normal(count)
        innovation = base_error * np.sqrt(scales[state])
        jump_value = (rng.binomial(1, jump["lambda_jump"], count)
                      * rng.normal(jump["mu_jump"], jump["sigma_jump"], count))
        reversion = theta_mr * (poc - paths[:, t - 1]) / paths[:, t - 1]
        log_change = means[state] - jump["lambda_jump"] * jump["mu_jump"] + reversion + innovation + jump_value
        paths[:, t] = paths[:, t - 1] * np.exp(log_change)
        if not np.isfinite(paths[:, t]).all():
            raise FloatingPointError("Non-finite MC paths; refusing a clipped substitute")
        previous_error = base_error
        regime_probabilities.append((np.bincount(state, minlength=len(initial)) / count).tolist())
    finals = paths[:, -1]
    model = KMeans(n_clusters=MC_CLUSTERS, random_state=RANDOM_STATE, n_init=10)
    raw_labels = model.fit_predict(finals.reshape(-1, 1))
    ordered = np.argsort(model.cluster_centers_.ravel())
    labels = np.empty_like(raw_labels)
    scenarios = []
    for index, old in enumerate(ordered):
        mask = raw_labels == old
        labels[mask] = index
        values = finals[mask]
        scenarios.append({"center": float(np.median(values)), "share": float(mask.mean()),
                          "range": np.quantile(values, [.1, .9]).tolist()})
    centers = model.cluster_centers_.ravel()[ordered]
    median = np.median(paths, axis=0)
    return {"paths": paths, "finals": finals, "scenarios": scenarios,
            "scenario_index": labels, "scenario_bounds": ((centers[:-1] + centers[1:]) / 2).tolist(),
            "median_path": median,
            "targets": {"T1": float(median[max(1, horizon // 3)]),
                        "T2": float(median[max(1, 2 * horizon // 3)]), "T3": float(median[-1])},
            "current_regime": int(initial.argmax()), "regime_basis": "same HMM as primary inference",
            "regime_probabilities": regime_probabilities, "jump_stats": jump}
