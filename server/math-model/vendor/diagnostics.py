"""
Математическая модель v2.6.3 — Блок 13: MC Diagnostics.

Convergence, distribution, jump_stats, cluster_stability.
"""
import numpy as np
from scipy.stats import skew, kurtosis

from config import (
    DIAG_CONVERGENCE_BLOCKS, DIAG_CONVERGENCE_THRESHOLD,
    DIAG_SKEW_THRESHOLD, DIAG_KURT_THRESHOLD,
    DIAG_JUMP_PARTICIPATION_MIN, DIAG_SILHOUETTE_MIN,
    MC_NSIMS,
)


def check_convergence(mc_finals: np.ndarray) -> dict:
    """4 блока по 2500. std(P50) / mean < 0.01 → OK."""
    block_size = MC_NSIMS // DIAG_CONVERGENCE_BLOCKS
    medians = []
    for i in range(DIAG_CONVERGENCE_BLOCKS):
        block = mc_finals[i * block_size:(i + 1) * block_size]
        medians.append(np.median(block))

    medians = np.array(medians)
    mean_med = np.mean(medians)
    std_med = np.std(medians)

    ratio = std_med / mean_med if mean_med != 0 else 0
    ok = ratio < DIAG_CONVERGENCE_THRESHOLD

    return {
        "block_medians": medians.tolist(),
        "std_ratio": float(ratio),
        "ok": ok,
        "warning": None if ok else f"MC convergence: std/mean = {ratio:.4f} > {DIAG_CONVERGENCE_THRESHOLD}",
    }


def check_distribution(mc_finals: np.ndarray) -> dict:
    """|skew| > 1.5 или kurt > 10 → WARNING."""
    s = float(skew(mc_finals))
    k = float(kurtosis(mc_finals))

    warnings = []
    if abs(s) > DIAG_SKEW_THRESHOLD:
        warnings.append(f"Skewness = {s:.2f} (threshold: ±{DIAG_SKEW_THRESHOLD})")
    if k > DIAG_KURT_THRESHOLD:
        warnings.append(f"Kurtosis = {k:.2f} (threshold: {DIAG_KURT_THRESHOLD})")

    return {
        "skewness": s,
        "kurtosis": k,
        "ok": len(warnings) == 0,
        "warnings": warnings,
    }


def check_jump_stats(jump: dict) -> dict:
    """jump_participation < 0.01 → WARNING."""
    participation = jump.get("lambda_jump", 0)
    ok = participation >= DIAG_JUMP_PARTICIPATION_MIN

    return {
        "lambda_jump": participation,
        "n_jumps": jump.get("n_jumps", 0),
        "ok": ok,
        "warning": None if ok else f"Jump participation = {participation:.4f} < {DIAG_JUMP_PARTICIPATION_MIN}",
    }


def check_cluster_stability(mc_finals: np.ndarray, labels: np.ndarray = None) -> dict:
    """silhouette < 0.3 → WARNING."""
    try:
        from sklearn.metrics import silhouette_score
        from sklearn.cluster import KMeans

        if labels is None:
            km = KMeans(n_clusters=3, random_state=42, n_init=10)
            labels = km.fit_predict(mc_finals.reshape(-1, 1))

        score = float(silhouette_score(mc_finals.reshape(-1, 1), labels))
    except Exception:
        score = 0.0

    ok = score >= DIAG_SILHOUETTE_MIN

    return {
        "silhouette": score,
        "ok": ok,
        "warning": None if ok else f"Silhouette = {score:.3f} < {DIAG_SILHOUETTE_MIN}",
    }


def run_diagnostics(mc_finals: np.ndarray, jump: dict) -> dict:
    """Полная диагностика."""
    convergence = check_convergence(mc_finals)
    distribution = check_distribution(mc_finals)
    jump_stats = check_jump_stats(jump)
    cluster = check_cluster_stability(mc_finals)

    all_warnings = []
    for check in [convergence, distribution, jump_stats, cluster]:
        if check.get("warning"):
            all_warnings.append(check["warning"])
        if check.get("warnings"):
            all_warnings.extend(check["warnings"])

    return {
        "convergence": convergence,
        "distribution": distribution,
        "jump_stats": jump_stats,
        "cluster_stability": cluster,
        "all_ok": len(all_warnings) == 0,
        "warnings": all_warnings,
    }
