"""Target ladders supported by first-passage probabilities of actual paths."""
from config import ROUTE_MIN_TOUCH_PROBABILITY


def build_level_plan(levels, S0, direction):
    """All selected directional landmarks, NOT a promised temporal price path.

    Unlike the admitted target ladder, this map is not truncated at the
    median forecast endpoint or by a touch-probability threshold.
    """
    if direction not in ('UP', 'DOWN', 'BULL', 'BEAR'):
        return []
    upward = direction in ('UP', 'BULL')
    candidates = [level for level in levels if level.get('is_strong')
                  and level['price'] != S0 and (level['price'] > S0) == upward]
    candidates.sort(key=lambda level:(abs(level['price']-S0), -level.get('power', 0)))
    result, seen = [], set()
    for level in candidates:
        price = float(level['price'])
        if price in seen:
            continue
        seen.add(price)
        result.append(dict(level, step=len(result)+1,
                           arrow='🟢▲' if upward else '🔴▼',
                           route_kind='complete_directional_level_map_not_price_forecast'))
    return result


def build_route(levels, S0, direction, *, minimum_probability=ROUTE_MIN_TOUCH_PROBABILITY):
    if direction not in ('UP', 'DOWN', 'BULL', 'BEAR'):
        return []
    upward = direction in ('UP', 'BULL')
    candidates = [level for level in levels
                  if level.get('is_strong') and (level['price'] > S0) == upward
                  and level['price'] != S0
                  and level.get('p_before_invalidation', 0.0) >= minimum_probability]
    candidates.sort(key=lambda level: abs(level['price'] - S0))
    result, seen = [], set()
    for level in candidates:
        key = round(float(level['price']), 8)
        if key in seen:
            continue
        seen.add(key)
        probability = float(level['p_before_invalidation'])
        result.append({
            **level, 'step': len(result) + 1, 'arrow': '🟢▲' if upward else '🔴▼',
            'confidence': probability, 'P_weighted': probability,
            'confidence_kind': 'model_probability_of_target_before_structural_cancellation',
            'route_kind': 'target_ladder_not_a_predicted_price_path',
        })
    return result
