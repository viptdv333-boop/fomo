"""Conservative forward Fokker-Planck solver in log price.

Finite-volume probability fluxes, implicit time stepping, no-flux domain
boundaries. Levels are observations, not artificial reflecting barriers.
This diffusion reference excludes MC jumps and stochastic GARCH fluctuations;
its scope is explicit and it is not counted as an independent ensemble vote.
"""
import numpy as np
from scipy.linalg import solve_banded
from config import PDE_NX, PDE_NT, PDE_K_GRID
from utils import snap_to_level


def solve_pde(S0, mu, local_vol_fn, horizon, levels=None, atr_last=0.0,
              sigma_bar=0.0, tf_hours=1.0, *, log_drift=False,
              drift_schedule=None, variance_schedule=None, theta_mr=0.0, poc=None):
    if S0 <= 0 or horizon < 1:
        raise ValueError("Positive origin and horizon are required")
    sigma0 = max(abs(float(local_vol_fn(S0))), 1e-8)
    drifts = np.asarray(drift_schedule if drift_schedule is not None else [mu], dtype=float)
    variances = np.asarray(variance_schedule if variance_schedule is not None else [sigma0 ** 2], dtype=float)
    if not np.isfinite(drifts).all() or not np.isfinite(variances).all() or (variances < 0).any():
        raise ValueError("Invalid PDE coefficients")
    width = max(.05, PDE_K_GRID * np.sqrt(max(float(variances.max()), sigma_bar ** 2) * horizon)
                + abs(float(drifts.mean())) * horizon)
    x = np.linspace(np.log(S0) - width, np.log(S0) + width, PDE_NX)
    prices = np.exp(x)
    dx = float(x[1] - x[0])
    local = np.array([max(abs(float(local_vol_fn(p))), 1e-8) for p in prices])
    relative_variance = (local / sigma0) ** 2 if variance_schedule is not None else np.ones_like(local)
    # A narrow normalized initial density, represented as cell probabilities.
    mass = np.exp(-.5 * ((x - np.log(S0)) / dx) ** 2)
    mass /= mass.sum()
    steps, snapshots = [], []
    dt = horizon / PDE_NT
    for step in range(PDE_NT):
        bar = min(int(step * dt), horizon - 1)
        mean = drifts[min(bar, len(drifts) - 1)]
        variance = (variances[min(bar, len(variances) - 1)] * relative_variance
                    if variance_schedule is not None else local * local)
        a = .5 * variance
        b = np.full(PDE_NX, mean) if log_drift else mean - .5 * variance
        if poc is not None and theta_mr:
            b = b + theta_mr * (poc - prices) / prices
        face_drift = .5 * (b[:-1] + b[1:])
        right, left = np.zeros(PDE_NX), np.zeros(PDE_NX)
        right[:-1] = a[:-1] / dx ** 2 + np.maximum(face_drift, 0) / dx
        left[1:] = a[1:] / dx ** 2 + np.maximum(-face_drift, 0) / dx
        # Q* is the FORWARD generator: incoming fluxes occupy off-diagonals.
        band = np.zeros((3, PDE_NX))
        band[0, 1:] = -dt * left[1:]
        band[1] = 1 + dt * (left + right)
        band[2, :-1] = -dt * right[:-1]
        mass = solve_banded((1, 1), band, mass, check_finite=True)
        if not np.isfinite(mass).all() or mass.min() < -1e-10:
            raise FloatingPointError("PDE produced an invalid probability density")
        mass = np.maximum(mass, 0)
        total = float(mass.sum())
        if abs(total - 1) > 1e-7:
            raise FloatingPointError(f"PDE probability mass not conserved: {total}")
        cdf = np.cumsum(mass)
        p10, p50, p90 = (float(np.interp(q, cdf, prices)) for q in (.1, .5, .9))
        steps.append({"step": step + 1, "time_bars": (step + 1) * dt,
                      "P10": p10, "P50": p50, "P90": p90,
                      "E_S": float(prices @ mass), "probability_mass": total})
    final = steps[-1]
    snapped = snap_to_level(final["E_S"], levels, .5 * atr_last) if levels and atr_last else None
    return {
        "steps": steps, **{key: final[key] for key in ("P10", "P50", "P90", "E_S")},
        "E_S_snapped": snapped if snapped is not None else final["E_S"],
        "price_grid": prices.tolist(), "probability_mass": mass.tolist(),
        "conf_rem": 0.0, "confidence_kind": "not_calibrated",
        "interval_width_pct": 100 * (final["P90"] - final["P10"]) / S0,
        "boundary_walls": [], "boundary_reflection": 0.0,
        "domain_boundary_mass": float(mass[:3].sum() + mass[-3:].sum()),
        "scope": "forward diffusion reference; MC jumps and stochastic volatility innovations excluded",
        "solver": "conservative implicit finite volume", "horizon": horizon,
        "spec_version": "v4.0",
    }
