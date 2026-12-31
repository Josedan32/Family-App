"""How Gym's progress is worked out. Pure: no database, no clock.

Weights are integer grams, and no weight is 0.
"""

from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal, NamedTuple

# Beyond this many reps the estimate says little about one.
MAX_REPS_FOR_1RM = 12

RecordKind = Literal["weight", "one_rep_max", "reps", "seconds"]
_KINDS: tuple[RecordKind, ...] = ("weight", "one_rep_max", "reps", "seconds")


class Lift(NamedTuple):
    """What one set moved: reps or seconds, never both."""

    weight_g: int
    reps: int | None
    seconds: int | None

    @property
    def amount(self) -> int:
        return self.reps or self.seconds or 0


@dataclass(frozen=True)
class Best:
    kind: RecordKind
    #: Grams, reps or seconds, by its kind.
    value: int
    lift: Lift


class _Slot(NamedTuple):
    """What competes with what: reps only with those of the same weight."""

    kind: RecordKind
    weight_g: int | None = None


Bests = Mapping[_Slot, Best]


def is_effective(kind: str, done: bool) -> bool:
    return done and kind == "working"


def counted_lift(
    kind: str, done: bool, weight_g: int | None, reps: int | None, seconds: int | None
) -> Lift | None:
    if not is_effective(kind, done) or not (reps or seconds):
        return None
    return Lift(weight_g or 0, reps, seconds)


def estimated_1rm_g(weight_g: int | None, reps: int | None) -> int | None:
    """Epley, in whole grams."""
    if not weight_g or not reps or reps > MAX_REPS_FOR_1RM:
        return None
    return weight_g if reps == 1 else weight_g * (30 + reps) // 30


def best_estimated_1rm_g(lifts: Iterable[Lift]) -> int | None:
    estimates = (estimated_1rm_g(lift.weight_g, lift.reps) for lift in lifts)
    return max((grams for grams in estimates if grams is not None), default=None)


def _marks(lift: Lift) -> Iterable[tuple[_Slot, int]]:
    if lift.reps is None:
        yield _Slot("seconds"), lift.amount
        return
    if lift.weight_g:
        yield _Slot("weight"), lift.weight_g
    if (estimate := estimated_1rm_g(lift.weight_g, lift.reps)) is not None:
        yield _Slot("one_rep_max"), estimate
    yield _Slot("reps", lift.weight_g), lift.reps


def bests(lifts: Iterable[Lift], since: Bests | None = None) -> dict[_Slot, Best]:
    """The best of each kind, on top of the ones there already were."""
    found = dict(since or {})
    for lift in lifts:
        for slot, value in _marks(lift):
            held = found.get(slot)
            # As good, the harder of the two is the one to show.
            if held is None or (value, lift.weight_g, lift.amount) > (
                held.value, held.lift.weight_g, held.lift.amount
            ):
                found[slot] = Best(slot.kind, value, lift)
    return found


def in_order(found: Bests) -> list[Best]:
    """By kind, and the heaviest first."""
    return sorted(found.values(), key=lambda b: (_KINDS.index(b.kind), -b.lift.weight_g))


def new_records(earlier: Bests, lifts: Iterable[Lift]) -> list[Best]:
    """What beats something. The first time of anything beats nothing."""
    return in_order({
        slot: best for slot, best in bests(lifts).items()
        if slot in earlier and best.value > earlier[slot].value
    })


def best_lift(lifts: Iterable[Lift], *, timed: bool) -> Lift | None:
    """The heaviest one, with the most reps. In time, the longest one."""
    same = [lift for lift in lifts if (lift.reps is None) == timed]
    if timed:
        return max(same, key=lambda lift: (lift.amount, lift.weight_g), default=None)
    return max(same, default=None, key=lambda lift: (lift.weight_g, lift.amount))


def week_of(day: date) -> date:
    """Its Monday."""
    return day - timedelta(days=day.weekday())


def last_weeks(today: date, count: int) -> list[date]:
    """The Mondays, oldest first. The last one is the week of today."""
    this = week_of(today)
    return [this - timedelta(weeks=back) for back in reversed(range(count))]


def muscle_sets[M: str](
    trained: Iterable[tuple[int, Iterable[M], Iterable[M]]],
) -> list[tuple[M, float]]:
    """Sets, what they train and what helps, into the sets of each muscle."""
    halves: dict[M, int] = defaultdict(int)
    for sets, primary, secondary in trained:
        main = set(primary)
        for muscle in main:
            halves[muscle] += 2 * sets
        for muscle in set(secondary) - main:
            halves[muscle] += sets
    ordered = sorted(halves.items(), key=lambda item: (-item[1], item[0]))
    return [(muscle, count / 2) for muscle, count in ordered]
