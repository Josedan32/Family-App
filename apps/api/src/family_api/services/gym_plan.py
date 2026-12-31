"""The planned sets of a routine's exercise, and the summary of them.

The web before per-set planning knows one count, one range and one weight for
all of them. It reads that summary and sends it back, so what it did not change
must not flatten the sets.
"""

from collections.abc import Sequence
from dataclasses import asdict, dataclass, replace
from typing import Any

from family_api.db.models.gym import GymRoutineExercise

# How the previous web calls each part, in the columns it shares with us.
SUMMARY_FIELDS = ("sets", "target_min", "target_max", "failure_sets", "start_weight_g")


@dataclass(frozen=True)
class PlannedSet:
    kind: str
    target_min: int | None
    target_max: int | None
    weight_g: int | None
    to_failure: bool


def summary(sets: Sequence[PlannedSet]) -> dict[str, Any]:
    """The range and the weight are those of the first working set."""
    first = next((one for one in sets if one.kind == "working"), sets[0])
    return {
        "sets": len(sets),
        "target_min": first.target_min,
        "target_max": first.target_max,
        "failure_sets": sum(one.to_failure for one in sets),
        "start_weight_g": first.weight_g,
    }


def _last_to_failure(sets: Sequence[PlannedSet], count: int) -> list[PlannedSet]:
    from_here = len(sets) - count
    return [replace(one, to_failure=i >= from_here) for i, one in enumerate(sets)]


def alike(line: dict[str, Any]) -> list[PlannedSet]:
    """As many equal sets as the summary says, the last ones to failure."""
    one = PlannedSet(
        "working", line["target_min"], line["target_max"], line["start_weight_g"], False
    )
    return _last_to_failure([one] * line["sets"], line["failure_sets"])


def planned_sets(line: GymRoutineExercise) -> list[PlannedSet]:
    """Without rows it was saved by the previous API while this one started."""
    if not line.planned_sets:
        return alike({name: getattr(line, name) for name in SUMMARY_FIELDS})
    return [
        PlannedSet(one.kind, one.target_min, one.target_max, one.weight_g, one.to_failure)
        for one in line.planned_sets
    ]


def _edited(sets: list[PlannedSet], line: dict[str, Any]) -> list[PlannedSet]:
    """Only what differs from the summary was changed, and it was for all of them."""
    known = summary(sets)
    count = line["sets"]
    sets = sets[:count] + [sets[-1]] * (count - len(sets))
    target = (line["target_min"], line["target_max"])
    if target != (known["target_min"], known["target_max"]):
        sets = [replace(one, target_min=target[0], target_max=target[1]) for one in sets]
    if line["start_weight_g"] != known["start_weight_g"]:
        sets = [replace(one, weight_g=line["start_weight_g"]) for one in sets]
    if line["failure_sets"] != known["failure_sets"]:
        sets = _last_to_failure(sets, line["failure_sets"])
    return sets


def resolve_sets(
    lines: Sequence[dict[str, Any]], stored: Sequence[GymRoutineExercise]
) -> list[list[PlannedSet]]:
    """The sets of each line sent: its own, or those of the stored line it comes from.

    A line of the previous web does not say which one that is. It is the one of
    the same exercise that looks most like it, and only once all are taken can
    another line, a duplicate, share one.
    """
    before = [((one.exercise_key, one.custom_exercise_id), planned_sets(one)) for one in stored]
    taken: set[int] = set()
    found: dict[int, int] = {}

    def likeness(line: dict[str, Any], index: int) -> int:
        known = summary(before[index][1])
        return sum(line[name] == known[name] for name in SUMMARY_FIELDS)

    pairs = [
        (likeness(line, j), i, j)
        for i, line in enumerate(lines) if line["planned_sets"] is None
        for j, (exercise, _) in enumerate(before)
        if exercise == (line["exercise_key"], line["custom_exercise_id"])
    ]
    pairs.sort(key=lambda pair: (-pair[0], pair[1], pair[2]))
    for _, i, j in pairs:
        if i not in found and j not in taken:
            found[i] = j
            taken.add(j)
    for _, i, j in pairs:
        found.setdefault(i, j)

    return [
        [PlannedSet(**one) for one in line["planned_sets"]] if line["planned_sets"] is not None
        else _edited(before[found[i]][1], line) if i in found
        else alike(line)
        for i, line in enumerate(lines)
    ]


def as_rows(sets: Sequence[PlannedSet]) -> list[dict[str, Any]]:
    return [asdict(one) for one in sets]
