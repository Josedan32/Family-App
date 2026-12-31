"""When a recurring movement falls due.

Not `recurrence.py`, which is about chores: there `biweekly` is every 14 days,
and here, as in a payroll, it is two dates of every month.
"""

import calendar
from datetime import date

FREQUENCIES = ("monthly", "biweekly")


def _days(frequency: str, day: int) -> tuple[int, ...]:
    if frequency == "monthly":
        return (day,)
    if frequency != "biweekly":
        raise ValueError(f"Unknown frequency: {frequency}")
    if day <= 15:
        return (day, day + 15)
    return (15, 31) if day == 31 else (day - 15, day)


def next_date(frequency: str, starts_on: date, earliest: date) -> date:
    """The first date from `earliest` on, that day included. Never before the start.

    Always worked out from the day of the start, so a short month moves one date
    and not the ones after it.
    """
    earliest = max(earliest, starts_on)
    days = _days(frequency, starts_on.day)
    year, month = earliest.year, earliest.month
    while True:
        last = calendar.monthrange(year, month)[1]
        for day in days:
            found = date(year, month, min(day, last))
            if found >= earliest:
                return found
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
