"""The dates of a recurring movement. "Quincenal" is two dates a month, not 14 days."""

from datetime import date, timedelta

import pytest

from family_api.recurring_dates import next_date


def _dates(frequency: str, starts_on: date, count: int) -> list[date]:
    found = [starts_on]
    while len(found) < count:
        found.append(next_date(frequency, starts_on, found[-1] + timedelta(days=1)))
    return found


def test_monthly_uses_the_last_day_of_a_short_month_and_then_returns() -> None:
    assert _dates("monthly", date(2027, 1, 31), 5) == [
        date(2027, 1, 31), date(2027, 2, 28), date(2027, 3, 31),
        date(2027, 4, 30), date(2027, 5, 31),
    ]


def test_monthly_uses_29_february_in_a_leap_year() -> None:
    assert _dates("monthly", date(2028, 1, 30), 3)[1:] == [date(2028, 2, 29), date(2028, 3, 30)]


def test_monthly_crosses_the_year() -> None:
    assert _dates("monthly", date(2026, 12, 5), 2)[1] == date(2027, 1, 5)


@pytest.mark.parametrize(
    ("day", "in_january", "in_february"),
    [
        (1, (1, 16), (1, 16)),
        (13, (13, 28), (13, 28)),
        (15, (15, 30), (15, 28)),
        (16, (1, 16), (1, 16)),
        (30, (15, 30), (15, 28)),
        (31, (15, 31), (15, 28)),
    ],
)
def test_biweekly_is_two_dates_a_month(
    day: int, in_january: tuple[int, int], in_february: tuple[int, int]
) -> None:
    dates = _dates("biweekly", date(2026, 12, day), 8)

    assert tuple(d.day for d in dates if (d.year, d.month) == (2027, 1)) == in_january
    assert tuple(d.day for d in dates if (d.year, d.month) == (2027, 2)) == in_february


def test_a_date_that_falls_on_the_earliest_day_counts() -> None:
    assert next_date("monthly", date(2026, 9, 10), date(2026, 12, 10)) == date(2026, 12, 10)
    assert next_date("biweekly", date(2026, 9, 10), date(2026, 12, 11)) == date(2026, 12, 25)


def test_nothing_falls_before_the_start() -> None:
    assert next_date("biweekly", date(2027, 3, 20), date(2027, 1, 1)) == date(2027, 3, 20)


@pytest.mark.parametrize("frequency", ["once", "weekly"])
def test_what_does_not_repeat_has_no_next_date(frequency: str) -> None:
    with pytest.raises(ValueError, match="Unknown frequency"):
        next_date(frequency, date(2027, 1, 1), date(2027, 1, 1))
