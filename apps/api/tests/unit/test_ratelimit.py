import pytest

from family_api import ratelimit
from family_api.errors import RateLimitedError
from family_api.ratelimit import check_rate_limit


class Clock:
    now = 1000.0

    def monotonic(self) -> float:
        return self.now


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    clock = Clock()
    monkeypatch.setattr(ratelimit, "time", clock)
    ratelimit.reset_rate_limits()
    return clock


def test_a_key_is_free_again_after_its_window(clock: Clock) -> None:
    for _ in range(2):
        check_rate_limit("auth:a", 2, 60)
    with pytest.raises(RateLimitedError):
        check_rate_limit("auth:a", 2, 60)
    clock.now += 60
    check_rate_limit("auth:a", 2, 60)


def test_expired_keys_are_forgotten_and_live_ones_kept(clock: Clock) -> None:
    for i in range(500):
        check_rate_limit(f"auth:{i}", 10, 60)
    check_rate_limit("join:a", 1, 3600)

    clock.now += 61
    check_rate_limit("auth:new", 10, 60)

    assert set(ratelimit._hits) == {"join:a", "auth:new"}
    with pytest.raises(RateLimitedError):
        check_rate_limit("join:a", 1, 3600)
