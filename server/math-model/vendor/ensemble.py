"""
Dynamic weight allocation for ensemble models.
"""
import numpy as np

REGIME_WEIGHTS = {
    "trending": {"MC": 0.60, "HMM": 0.25, "PDE": 0.10, "OGY": 0.05},
    "ranging": {"MC": 0.35, "HMM": 0.30, "PDE": 0.25, "OGY": 0.10},
    "volatile": {"MC": 0.45, "HMM": 0.35, "PDE": 0.15, "OGY": 0.05},
}

ADX_TREND_THRESHOLD = 25.0
VOL_VOLATILE_THRESHOLD = 0.04


def detect_market_regime(adx: np.ndarray, volatility: np.ndarray) -> str:
    avg_adx = np.mean(adx[-20:]) if len(adx) >= 20 else np.mean(adx)
    avg_vol = np.mean(volatility[-20:]) if len(volatility) >= 20 else np.mean(volatility)

    if avg_vol > VOL_VOLATILE_THRESHOLD:
        return "volatile"
    elif avg_adx > ADX_TREND_THRESHOLD:
        return "trending"
    else:
        return "ranging"


def compute_dynamic_weights(engines: dict, market_regime: str) -> dict:
    if market_regime not in REGIME_WEIGHTS:
        market_regime = "trending"

    weights = dict(REGIME_WEIGHTS[market_regime])
    total = sum(weights.values())
    weights = {k: v / total for k, v in weights.items()}

    return weights


def compute_correlation_penalty(predictions: dict[str, np.ndarray],
                                threshold: float = 0.8) -> dict[str, float]:
    engines = list(predictions.keys())
    n = len(engines)
    penalties = {e: 1.0 for e in engines}

    for i in range(n):
        for j in range(i + 1, n):
            corr = np.corrcoef(
                predictions[engines[i]],
                predictions[engines[j]]
            )[0, 1]
            if abs(corr) > threshold:
                penalties[engines[j]] *= 0.7

    return penalties
