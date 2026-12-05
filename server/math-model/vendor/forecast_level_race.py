"""Competing first passages on the SAME weighted predictive close paths."""
import numpy as np
from distributions import normalized_weights


def level_race(paths, levels, origin, path_weights=None):
    paths = np.asarray(paths, dtype=float)
    if (paths.ndim != 2 or not len(paths) or paths.shape[1] < 2
            or not np.isfinite(paths).all() or (paths <= 0).any()
            or not np.isfinite(origin) or origin <= 0
            or not np.allclose(paths[:, 0], origin, rtol=1e-12, atol=0)):
        raise ValueError('Aligned positive predictive paths are required')
    weights = normalized_weights(len(paths), path_weights)
    known = [level for level in levels if level.get('is_strong')]
    upper = min((level for level in known if level['price'] > origin),
                key=lambda level: level['price'], default=None)
    lower = max((level for level in known if level['price'] < origin),
                key=lambda level: level['price'], default=None)
    result = dict(upper=upper, lower=lower, available=upper is not None and lower is not None,
                  horizon=paths.shape[1]-1, probability_kind='weighted predictive close first passages',
                  cancellation_applied=False)
    if not result['available']:
        result['reason'] = 'Both upper and lower strong levels are required'
        return result
    future = paths[:, 1:]
    up = future >= upper['price']
    down = future <= lower['price']
    sentinel = paths.shape[1]
    up_at = np.where(up.any(axis=1), up.argmax(axis=1)+1, sentinel)
    down_at = np.where(down.any(axis=1), down.argmax(axis=1)+1, sentinel)
    neither = (up_at == sentinel) & (down_at == sentinel)
    result.update(p_upper_first=float(weights[up_at < down_at].sum()),
                  p_lower_first=float(weights[down_at < up_at].sum()),
                  p_neither=float(weights[neither].sum()),
                  p_upper_touch=float(weights[up.any(axis=1)].sum()),
                  p_lower_touch=float(weights[down.any(axis=1)].sum()))
    return result
