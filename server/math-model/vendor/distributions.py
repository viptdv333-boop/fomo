"""Common probability events and weighted empirical distributions."""
import numpy as np


def normalized_weights(count, weights=None):
    values = np.ones(count, dtype=float) if weights is None else np.asarray(weights, dtype=float)
    if values.shape != (count,) or not np.isfinite(values).all() or (values < 0).any() or values.sum() <= 0:
        raise ValueError('Invalid probability weights')
    return values / values.sum()


def weighted_quantile(values, probabilities, weights=None):
    values = np.asarray(values, dtype=float)
    weight = normalized_weights(len(values), weights)
    order = np.argsort(values)
    values, weight = values[order], weight[order]
    return np.interp(probabilities, np.cumsum(weight), values)


def endpoint_probabilities(values, S0, threshold=.003, weights=None):
    values = np.asarray(values, dtype=float)
    weight = normalized_weights(len(values), weights)
    up = float(weight[values > S0 * (1 + threshold)].sum())
    down = float(weight[values < S0 * (1 - threshold)].sum())
    return {'p_up': up, 'p_down': down, 'p_flat': max(0.0, 1.0 - up - down)}


def cancellation_bars(paths, invalidation=None, atr_last=0.0):
    paths = np.asarray(paths, dtype=float)
    count, width = paths.shape
    result = np.full(count, width, dtype=int)
    if not invalidation or invalidation.get('invalidation_direction') not in ('UP', 'DOWN'):
        return result
    level = float(invalidation['level'])
    direction = invalidation['invalidation_direction']
    behind = paths > level if direction == 'UP' else paths < level
    depth = paths - level if direction == 'UP' else level - paths
    # Bar zero is the known origin, not a confirmation close.
    for t in range(2, width):
        hit = behind[:, t - 1] & behind[:, t] & (depth[:, t] >= .5 * atr_last)
        result[(result == width) & hit] = t
    return result
