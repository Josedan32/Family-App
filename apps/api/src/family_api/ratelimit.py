"""In-memory fixed-window rate limiter.

Per-process, so it does not survive multiple workers. That is acceptable for a
single-household deployment; Phase 3 introduces Redis (spec §7.5) and this
moves there.
"""

import time

from family_api.errors import RateLimitedError

_SWEEP_SECONDS = 60

# When each hit stops counting, oldest first.
_hits: dict[str, list[float]] = {}
_next_sweep = 0.0


def check_rate_limit(key: str, limit: int, window_seconds: int) -> None:
    now = time.monotonic()
    _forget_expired(now)
    live = [expiry for expiry in _hits.get(key, []) if expiry > now]
    if len(live) >= limit:
        raise RateLimitedError
    _hits[key] = [*live, now + window_seconds]


def _forget_expired(now: float) -> None:
    """There is a key per visitor, so the ones that left must not pile up."""
    global _next_sweep
    if now < _next_sweep:
        return
    _next_sweep = now + _SWEEP_SECONDS
    for key in [key for key, expiries in _hits.items() if expiries[-1] <= now]:
        del _hits[key]


def reset_rate_limits() -> None:
    """Test hook."""
    global _next_sweep
    _hits.clear()
    _next_sweep = 0.0
