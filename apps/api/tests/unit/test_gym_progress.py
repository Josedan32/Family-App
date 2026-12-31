"""The numbers of Gym's progress. Every figure here was worked out by hand."""

from datetime import date

import pytest

from family_api.services.gym_progress import (
    Lift,
    best_lift,
    bests,
    counted_lift,
    estimated_1rm_g,
    last_weeks,
    muscle_sets,
    new_records,
    week_of,
)


def _reps(weight_g: int, reps: int) -> Lift:
    return Lift(weight_g, reps, None)


def _time(seconds: int, weight_g: int = 0) -> Lift:
    return Lift(weight_g, None, seconds)


@pytest.mark.parametrize(
    ("weight_g", "reps", "grams"),
    [
        (100_000, 1, 100_000),  # One rep is what was lifted, not 103.3 kg.
        (90_000, 10, 120_000),  # 90 × (1 + 10/30)
        (90_000, 12, 126_000),  # 90 × 1.4
        (50_001, 7, 61_667),  # 61667.9: whole grams, rounded down.
        (90_000, 13, None),
        (90_000, 15, None),
        (90_000, 0, None),
        (90_000, None, None),
        (0, 5, None),
        (None, 5, None),
    ],
)
def test_the_estimated_one_rep_max(weight_g, reps, grams) -> None:
    assert estimated_1rm_g(weight_g, reps) == grams


@pytest.mark.parametrize(
    ("kind", "done", "weight_g", "reps", "seconds", "lift"),
    [
        ("working", True, 50_000, 8, None, _reps(50_000, 8)),
        ("working", True, None, 8, None, _reps(0, 8)),
        ("working", True, None, None, 40, _time(40)),
        ("working", False, 50_000, 8, None, None),
        ("warmup", True, 200_000, 8, None, None),
        ("drop", True, 50_000, 8, None, None),
        ("working", True, 50_000, 0, None, None),  # Nothing was lifted.
        ("working", True, 50_000, None, None, None),
    ],
)
def test_only_working_sets_that_were_done_count(
    kind, done, weight_g, reps, seconds, lift
) -> None:
    assert counted_lift(kind, done, weight_g, reps, seconds) == lift


def _broken(before: list[Lift], now: list[Lift]) -> list[tuple[str, Lift]]:
    return [(best.kind, best.lift) for best in new_records(bests(before), now)]


@pytest.mark.parametrize(
    ("before", "now", "records"),
    [
        ([], [_reps(50, 8)], []),
        # 90 × 38/30 = 114 and 115 × 36/30 = 138.
        ([_reps(90, 8)], [_reps(115, 6)],
         [("weight", _reps(115, 6)), ("one_rep_max", _reps(115, 6))]),
        # Heavier, but worth less: 100 × 40/30 = 133 against 105 × 33/30 = 115.
        ([_reps(100, 10)], [_reps(105, 3)], [("weight", _reps(105, 3))]),
        # Worth more without being the heaviest: 120 × 31/30 is only one rep, so 120.
        ([_reps(120, 1)], [_reps(100, 9)], [("one_rep_max", _reps(100, 9))]),
        # Beyond 12 reps there is no estimate, but they are more reps.
        ([_reps(50, 13)], [_reps(50, 15)], [("reps", _reps(50, 15))]),
        ([_reps(50, 8)], [_reps(50, 9)],
         [("one_rep_max", _reps(50, 9)), ("reps", _reps(50, 9))]),
        ([_reps(50, 8)], [_reps(50, 8)], []),
        # Many reps with a weight never used before beat nothing.
        ([_reps(50, 8)], [_reps(40, 20)], []),
        # Each one with its own set.
        ([_reps(100, 5), _reps(80, 8)], [_reps(110, 1), _reps(100, 7), _reps(80, 9)],
         [("weight", _reps(110, 1)), ("one_rep_max", _reps(100, 7)),
          ("reps", _reps(100, 7)), ("reps", _reps(80, 9))]),
        # The first estimate, and the first time with weight, are first times.
        ([_reps(50, 15)], [_reps(60, 5)], [("weight", _reps(60, 5))]),
        ([_reps(0, 10)], [_reps(10, 5)], []),
        # Without a weight, the reps. In time, the seconds.
        ([_reps(0, 10)], [_reps(0, 11)], [("reps", _reps(0, 11))]),
        ([_reps(20, 10)], [_reps(0, 20)], []),
        ([_time(40)], [_time(45)], [("seconds", _time(45))]),
        ([_time(40)], [_time(35, 10)], []),
        ([_reps(0, 10)], [_time(45)], []),
        # The best of the day, once.
        ([_reps(50, 8)], [_reps(55, 5), _reps(60, 4), _reps(60, 5)],
         [("weight", _reps(60, 5)), ("one_rep_max", _reps(60, 5))]),
    ],
)
def test_each_record_on_its_own(before, now, records) -> None:
    assert _broken(before, now) == records


@pytest.mark.parametrize(
    ("lifts", "timed", "best"),
    [
        ([_reps(90, 8), _reps(100, 3), _reps(100, 5), _reps(60, 20)], False, _reps(100, 5)),
        ([_reps(0, 8), _reps(0, 11)], False, _reps(0, 11)),
        ([_time(40), _time(50), _time(45, 10)], True, _time(50)),
        ([], False, None),
        # From before the exercise changed what it measures.
        ([_reps(50, 8)], True, None),
    ],
)
def test_the_best_set_of_a_day(lifts, timed, best) -> None:
    assert best_lift(lifts, timed=timed) == best


@pytest.mark.parametrize(
    ("day", "monday"),
    [
        (date(2026, 3, 2), date(2026, 3, 2)),
        (date(2026, 3, 8), date(2026, 3, 2)),  # Sunday closes the week.
        (date(2026, 3, 9), date(2026, 3, 9)),
        (date(2027, 1, 1), date(2026, 12, 28)),
    ],
)
def test_weeks_go_from_monday_to_sunday(day, monday) -> None:
    assert week_of(day) == monday


def test_the_last_weeks_end_with_this_one() -> None:
    assert last_weeks(date(2026, 3, 11), 3) == [
        date(2026, 2, 23), date(2026, 3, 2), date(2026, 3, 9),
    ]


def test_a_set_is_one_for_what_it_trains_and_half_for_what_helps() -> None:
    sets = muscle_sets([
        (3, ("chest",), ("triceps", "shoulders")),
        (2, ("triceps", "chest"), ("chest",)),  # Never one and a half.
        (1, ("shoulders",), ()),
    ])
    # Chest 3 + 2; triceps 1.5 + 2; shoulders 1.5 + 1. The most trained first.
    assert sets == [("chest", 5.0), ("triceps", 3.5), ("shoulders", 2.5)]
