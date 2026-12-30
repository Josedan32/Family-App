"""Each set of a routine is its own. The web before that keeps working."""

from typing import Any
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, func, select

from family_api.db.models.gym import GymRoutineSet

from .test_gym import PRESS, SQUAT, Headers, _line, _put, _routine, _routines, ana, daniel

__all__ = ["ana", "daniel"]
pytestmark = pytest.mark.asyncio

SUMMARY = ("sets", "target_min", "target_max", "failure_sets", "start_weight_g")


def _set(weight_g: int | None, low: int | None, high: int | None = None, **changes: Any) -> dict:
    return {
        "kind": "working", "target_min": low, "target_max": high or low, "weight_g": weight_g,
        "to_failure": False, **changes,
    }


# A warmup, two different ones and the last to failure.
PYRAMID = [
    _set(20000, 12, kind="warmup"), _set(40000, 8, 10), _set(45000, 6, 8),
    _set(50000, 5, to_failure=True),
]
FLAT = [_set(30000, 10)] * 2


def _plan(*sets: dict[str, Any], key: str = SQUAT, **changes: Any) -> dict[str, Any]:
    return {
        "exercise_key": key, "custom_exercise_id": None, "rir_min": 1, "rir_max": 2,
        "rest_seconds": 120, "note": None, "planned_sets": list(sets), **changes,
    }


def _as_before(line: dict[str, Any], **changes: Any) -> dict[str, Any]:
    """What the previous web sends back for a line it read."""
    known = ("exercise_key", "custom_exercise_id", "rir_min", "rir_max", "rest_seconds", "note")
    return {name: line[name] for name in (*known, *SUMMARY)} | changes


async def _saved(client: AsyncClient, headers: Headers, *lines: dict, id: object = None) -> list:
    response = await _put(client, headers, _routine(*lines), id)
    assert response.status_code == 200, response.text
    [routine] = await _routines(client, headers)
    assert routine == response.json()
    return routine["exercises"]


async def test_two_sets_with_different_weights_come_back_as_they_were(client, daniel) -> None:
    [line] = await _saved(client, daniel, _plan(*PYRAMID))
    assert line["planned_sets"] == PYRAMID


async def test_the_previous_web_reads_a_summary_of_the_working_sets(client, daniel) -> None:
    [line] = await _saved(client, daniel, _plan(*PYRAMID))
    assert [line[name] for name in SUMMARY] == [4, 8, 10, 1, 40000]


async def test_a_new_routine_of_the_previous_web_gets_its_sets(client, daniel) -> None:
    [line] = await _saved(
        client, daniel, _line(sets=3, target_min=8, target_max=12, failure_sets=1)
    )
    alike = _set(7938, 8, 12)
    assert line["planned_sets"] == [alike, alike, {**alike, "to_failure": True}]
    assert [line[name] for name in SUMMARY] == [3, 8, 12, 1, 7938]


async def _edited_before(
    client: AsyncClient, headers: Headers, plan: list[dict], **changes: Any
) -> list[dict]:
    id = uuid4()
    [line] = await _saved(client, headers, _plan(*plan), id=id)
    [line] = await _saved(client, headers, _as_before(line, **changes), id=id)
    return line["planned_sets"]


async def test_the_previous_web_keeps_the_sets_it_does_not_touch(client, daniel) -> None:
    assert await _edited_before(
        client, daniel, PYRAMID, rir_min=0, rest_seconds=60, note="Lento"
    ) == PYRAMID


async def test_more_sets_from_the_previous_web_copy_the_last(client, daniel) -> None:
    assert await _edited_before(client, daniel, PYRAMID, sets=6) == [
        *PYRAMID, PYRAMID[-1], PYRAMID[-1]
    ]


async def test_fewer_sets_from_the_previous_web_go_from_the_end(client, daniel) -> None:
    assert await _edited_before(client, daniel, PYRAMID, sets=2) == PYRAMID[:2]


@pytest.mark.parametrize(
    ("changes", "everywhere"),
    [
        ({"start_weight_g": 42000}, {"weight_g": 42000}),
        ({"target_min": 5, "target_max": 7}, {"target_min": 5, "target_max": 7}),
    ],
)
async def test_what_the_previous_web_changes_goes_to_every_set(
    client, daniel, changes, everywhere
) -> None:
    assert await _edited_before(client, daniel, PYRAMID, **changes) == [
        {**one, **everywhere} for one in PYRAMID
    ]


async def test_failure_from_the_previous_web_is_for_the_last_ones(client, daniel) -> None:
    sets = await _edited_before(client, daniel, PYRAMID, failure_sets=2)
    assert [one["to_failure"] for one in sets] == [False, False, True, True]


async def test_the_sets_follow_an_exercise_the_previous_web_moves(client, daniel) -> None:
    id = uuid4()
    lines = await _saved(client, daniel, _plan(*PYRAMID), _plan(*FLAT, key=PRESS), id=id)
    moved = await _saved(client, daniel, *map(_as_before, reversed(lines)), id=id)
    assert [(e["exercise_key"], e["planned_sets"]) for e in moved] == [
        (PRESS, FLAT), (SQUAT, PYRAMID)
    ]


async def test_the_same_exercise_twice_is_not_mixed_up_when_moved(client, daniel) -> None:
    id = uuid4()
    lines = await _saved(client, daniel, _plan(*PYRAMID), _plan(*FLAT), id=id)
    moved = await _saved(client, daniel, *map(_as_before, reversed(lines)), id=id)
    assert [e["planned_sets"] for e in moved] == [FLAT, PYRAMID]


async def test_the_sets_go_with_an_exercise_the_previous_web_duplicates(client, daniel) -> None:
    id = uuid4()
    [line] = await _saved(client, daniel, _plan(*PYRAMID), id=id)
    copy = _as_before(line)
    assert [
        e["planned_sets"] for e in await _saved(client, daniel, copy, copy, _line(PRESS), id=id)
    ][:2] == [PYRAMID, PYRAMID]


async def test_a_routine_saved_by_the_previous_api_has_its_sets(
    client, db_session, daniel
) -> None:
    """While one version replaces the other, the old one writes only the summary."""
    [before] = await _saved(client, daniel, _line())
    await db_session.execute(delete(GymRoutineSet))
    await db_session.commit()
    [routine] = await _routines(client, daniel)
    assert routine["exercises"] == [before]


async def test_saving_twice_leaves_one_of_each_set(client, db_session, daniel) -> None:
    id = uuid4()
    for _ in range(2):
        await _saved(client, daniel, _plan(*PYRAMID), id=id)
    assert await db_session.scalar(select(func.count()).select_from(GymRoutineSet)) == 4


@pytest.mark.parametrize(
    "line",
    [
        _plan(),
        _plan(*[_set(1, 1)] * 31),
        _plan({**_set(1, 8), "target_max": None}),
        _plan({**_set(1, 8), "target_max": 6}),
        _plan(_set(-1, 8)),
        _plan(_set(1, 8, kind="other")),
        {**_plan(), "planned_sets": None},
    ],
)
async def test_sets_that_make_no_sense_are_rejected(client, daniel, line) -> None:
    assert (await _put(client, daniel, _routine(line))).status_code == 422
