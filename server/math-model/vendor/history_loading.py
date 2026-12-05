"""Runtime history selection; raw research archives are never truncated here."""
from config import HISTORY_MAX_BARS


def resolve_history_limit(requested=None):
    limit = HISTORY_MAX_BARS if requested is None else requested
    if isinstance(limit, bool) or not isinstance(limit, int) or not 250 <= limit <= HISTORY_MAX_BARS:
        raise ValueError(f'History limit must be between 250 and {HISTORY_MAX_BARS} bars')
    return limit


def recent_history(frame, requested=None):
    """Keep the latest available candles, without padding shorter sources."""
    return frame.iloc[-resolve_history_limit(requested):].reset_index(drop=True)
