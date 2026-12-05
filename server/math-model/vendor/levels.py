"""Strong fractal S/R from the terminal algorithm; no calculated pivot levels."""
import math
import numpy as np
from utils import calc_atr, human_time, tf_label
from terminal_levels import build_terminal_levels, select_strongest_levels, williams_fractal
from terminal_structure import market_structure, balance_state
from distributions import normalized_weights, weighted_quantile, cancellation_bars
from config import LEVELS_R_COUNT, LEVELS_S_COUNT


def terminal_context(df, tf_hours, vp, atr_last):
    high, low, close, volume, open_ = (df[col].to_numpy(dtype=float)
                                      for col in ("high", "low", "close", "volume", "open"))
    atr = calc_atr(high, low, close, 14)
    structure = market_structure(high, low, close, volume, k=3)
    balance = balance_state(high, low, close)
    fractals = williams_fractal(high, low, period=7)
    sequence = sorted([{"price": f["price"], "idx": f["index"]}
                       for group in fractals.values() for f in group], key=lambda p: p["idx"])
    return {"close": close, "high": high, "low": low, "open_": open_, "volume": volume,
            "atr": atr, "atr_last": atr_last, "tf_hours": tf_hours, "vp": vp,
            "fractals": fractals, "market_structure": structure,
            "local_trend_start_idx": (structure.get("active_leg") or {}).get("from_idx", 0),
            "sections_results": {1: {"range": balance or {}, "structure_seq": sequence}}}


def compute_all_levels(df, tf_hours, vp, atr_last):
    context = terminal_context(df, tf_hours, vp, atr_last)
    all_levels = build_terminal_levels(df, context)
    # Only confirmed strong levels. No ordinary levels fill vacant positions.
    strong = [level for level in all_levels if level["is_strong"]]
    result = {"resistances": [], "supports": [], "candidates": {},
              "source": "terminal strongest fractal levels, reference 20c461b0",
              "pivots_included": False, "candidate_count": len(all_levels)}
    result['selection'] = {}
    for side, key, limit in (("up", "resistances", LEVELS_R_COUNT),
                             ("down", "supports", LEVELS_S_COUNT)):
        available = sum(level['side'] == side for level in strong)
        for level in select_strongest_levels(strong, side, limit=limit):
            record = dict(level)
            price = float(record["center"])
            record.update({"price": price, "name": f"STRONG.{tf_label(tf_hours)}.{price:g}",
                           "tag": "С", "source": "confirmed_fractal", "source_tf": tf_label(tf_hours)})
            result[key].append(record)
        result['selection'][key] = dict(requested=limit, available=available,
                                        selected=len(result[key]),
                                        shortfall=max(0, limit-available))
    result["ta_levels"] = {level["name"]: level["price"]
                           for level in result["resistances"] + result["supports"]}
    result["ta_count"] = len(result["ta_levels"])
    result["by_tag"] = {"С": result["resistances"] + result["supports"]}
    return result


def compute_p_touch(mc_paths, levels, S0, tf_hours, atr_last=0.0, *,
                    path_weights=None, invalidation=None):
    """Weighted first passage before structural cancellation on simulated closes."""
    paths = np.asarray(mc_paths, dtype=float)
    weights = normalized_weights(len(paths), path_weights)
    cancel = cancellation_bars(paths, invalidation, atr_last)
    width = paths.shape[1]
    result = []
    for level in levels:
        price = float(level["price"])
        mask = paths >= price if price > S0 else paths <= price
        mask[:, 0] = False
        hit = mask.any(axis=1)
        first = np.where(hit, mask.argmax(axis=1), width)
        valid = hit & (first < cancel)
        p_touch = float(weights[hit].sum())
        p_before = float(weights[valid].sum())
        if valid.any() and p_before > 0:
            p10, median, p90 = weighted_quantile(first[valid], [.1, .5, .9], weights[valid])
            times = {"p10": float(p10), "median": float(median), "p90": float(p90)}
            human = human_time(float(median), tf_hours)
        else:
            times, human, median = None, "не достигнут в симуляциях", None
        result.append({
            **level, "p_touch": p_touch, "p_before_invalidation": p_before,
            "touch_paths": int(hit.sum()), "valid_touch_paths": int(valid.sum()),
            "simulation_paths": len(paths), "t_mc_bars": float(median) if median is not None else None,
            "touch_time_bars": times, "t_first_bars": float(median) if median is not None else None,
            "t_first_human": human, "t_atr_bars": None, "t_atr_human": None,
            "timing_basis": "weighted first-passage time conditional on success before cancellation",
            "probability_kind": "model_probability_not_empirically_calibrated",
        })
    return result
