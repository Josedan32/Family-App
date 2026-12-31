"""Gym: routines, own exercises and the weight unit. Private to each member."""

from typing import Any
from uuid import uuid4

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from family_api.db.models.gym import GymRoutine, GymRoutineExercise, GymSettings
from family_api.db.models.household import HouseholdMember
from family_api.ids import new_id
from family_api.services import gym as gym_service

from .test_personal_hub_access import _joined, _register, set_hub_access

GYM = "/api/v1/me/hub/gym"
SQUAT = "Barbell_Squat"
PRESS = "Barbell_Bench_Press_-_Medium_Grip"

Headers = dict[str, str]


@pytest_asyncio.fixture
async def daniel(client: AsyncClient) -> Headers:
    headers = await _register(client, "Daniel")
    await client.post("/api/v1/households", json={"name": "Hogar"}, headers=headers)
    return headers


@pytest_asyncio.fixture
async def ana(client: AsyncClient, daniel: Headers) -> Headers:
    return await _joined(client, daniel, "Ana", "admin")


def _line(key: str | None = SQUAT, **changes: Any) -> dict[str, Any]:
    return {
        "exercise_key": key, "custom_exercise_id": None, "sets": 4,
        "target_min": 8, "target_max": 12, "rir_min": 1, "rir_max": 2, "failure_sets": 1,
        "rest_seconds": 120, "start_weight_g": 7938, "note": "Pausa abajo", **changes,
    }


def _routine(*lines: dict[str, Any], **changes: Any) -> dict[str, Any]:
    return {
        "name": "Pierna", "weekday": 0, "notes": None,
        "exercises": list(lines) or [_line()], **changes,
    }


async def _put(client: AsyncClient, headers: Headers, body: dict, id: object = None) -> Any:
    return await client.put(f"{GYM}/routines/{id or uuid4()}", json=body, headers=headers)


async def _routines(client: AsyncClient, headers: Headers) -> list[dict]:
    return (await client.get(f"{GYM}/routines", headers=headers)).json()


async def _own(client: AsyncClient, headers: Headers, **changes: Any) -> dict[str, Any]:
    created = await client.post(
        f"{GYM}/exercises",
        json={
            "name": "Remo casero", "primary_muscle": "lats", "secondary_muscles": ["biceps"],
            "equipment": "other", "measure": "reps", **changes,
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    return created.json()


@pytest.mark.asyncio
async def test_a_routine_comes_back_whole_and_in_order(client, daniel) -> None:
    own = await _own(client, daniel, measure="time")
    lines = [
        _line(PRESS),
        _line(None, custom_exercise_id=own["id"], target_min=30, target_max=45),
        _line(
            SQUAT, target_min=None, target_max=None, rir_min=None, rir_max=None,
            failure_sets=0, rest_seconds=None, start_weight_g=None, note=None,
        ),
    ]
    saved = await _put(client, daniel, _routine(*lines, notes="Calentar"))

    assert saved.status_code == 200
    [routine] = await _routines(client, daniel)
    assert routine == saved.json()
    assert (routine["name"], routine["weekday"], routine["notes"]) == ("Pierna", 0, "Calentar")
    sent = [{k: e[k] for k in line} for e, line in zip(routine["exercises"], lines, strict=True)]
    assert sent == lines
    assert [(e["name"], e["measure"], e["equipment"]) for e in routine["exercises"]] == [
        ("Press de banca con barra", "reps", "barbell"),
        ("Remo casero", "time", "other"),
        ("Sentadilla con barra", "reps", "barbell"),
    ]


@pytest.mark.asyncio
async def test_repeating_a_put_leaves_one_routine(client, db_session, daniel) -> None:
    id = uuid4()
    first = await _put(client, daniel, _routine(_line(), _line(PRESS)), id)
    second = await _put(client, daniel, _routine(_line(), _line(PRESS)), id)

    assert first.json() == second.json()
    assert len(await _routines(client, daniel)) == 1
    assert await db_session.scalar(select(func.count()).select_from(GymRoutineExercise)) == 2


@pytest.mark.asyncio
async def test_a_put_replaces_the_whole_routine(client, daniel) -> None:
    id = uuid4()
    await _put(client, daniel, _routine(_line(), _line(PRESS)), id)
    await _put(client, daniel, _routine(_line(PRESS), name="Pecho", weekday=None), id)

    [routine] = await _routines(client, daniel)
    assert (routine["name"], routine["weekday"]) == ("Pecho", None)
    assert [e["exercise_key"] for e in routine["exercises"]] == [PRESS]


@pytest.mark.asyncio
async def test_one_bad_exercise_saves_nothing(client, daniel) -> None:
    id = uuid4()
    created = await _put(client, daniel, _routine(_line(), _line("Nope")), id)
    assert (created.status_code, created.json()["type"]) == (422, "unknown_exercise")
    assert await _routines(client, daniel) == []

    await _put(client, daniel, _routine(_line()), id)
    before = await _routines(client, daniel)
    await _put(client, daniel, _routine(_line(PRESS), _line("Nope"), name="Otra"), id)
    assert await _routines(client, daniel) == before


@pytest.mark.asyncio
async def test_someone_elses_exercise_is_unknown(client, daniel, ana) -> None:
    hers = await _own(client, ana)
    saved = await _put(
        client, daniel, _routine(_line(None, custom_exercise_id=hers["id"]))
    )
    assert (saved.status_code, saved.json()["type"]) == (422, "unknown_exercise")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "changes",
    [
        {"exercise_key": None},
        {"custom_exercise_id": str(uuid4())},
        {"target_min": 12, "target_max": 8},
        {"target_min": 8, "target_max": None},
        {"rir_min": 3, "rir_max": 1},
        {"failure_sets": 5},
        {"sets": 0},
        {"start_weight_g": -1},
        {"start_weight_g": 7937.8},
    ],
)
async def test_a_line_that_makes_no_sense_is_rejected(client, daniel, changes) -> None:
    assert (await _put(client, daniel, _routine(_line(**changes)))).status_code == 422
    assert await _routines(client, daniel) == []


@pytest.mark.asyncio
async def test_a_second_active_routine_on_a_day_conflicts(client, daniel, ana) -> None:
    monday, other = uuid4(), uuid4()
    await _put(client, daniel, _routine(), monday)

    taken = await _put(client, daniel, _routine(name="Pecho"), other)
    assert (taken.status_code, taken.json()["type"]) == (409, "weekday_taken")
    assert len(await _routines(client, daniel)) == 1
    # Another day, no day, and someone else's Monday are all free.
    assert (await _put(client, daniel, _routine(weekday=1), other)).status_code == 200
    assert (await _put(client, daniel, _routine(weekday=None))).status_code == 200
    assert (await _put(client, daniel, _routine(weekday=None))).status_code == 200
    assert (await _put(client, ana, _routine())).status_code == 200

    moved = await _put(client, daniel, _routine(weekday=0), other)
    assert moved.json()["type"] == "weekday_taken"
    await client.delete(f"{GYM}/routines/{monday}", headers=daniel)
    assert (await _put(client, daniel, _routine(weekday=0), other)).status_code == 200


@pytest.mark.asyncio
async def test_a_deleted_routine_is_archived_and_does_not_come_back(
    client, db_session, daniel
) -> None:
    id = uuid4()
    await _put(client, daniel, _routine(), id)

    assert (await client.delete(f"{GYM}/routines/{id}", headers=daniel)).status_code == 204
    assert (await client.delete(f"{GYM}/routines/{id}", headers=daniel)).status_code == 204
    assert await _routines(client, daniel) == []
    assert await db_session.scalar(select(GymRoutine.archived_at)) is not None
    assert (await _put(client, daniel, _routine(), id)).status_code == 404


@pytest.mark.asyncio
async def test_archiving_an_own_exercise_keeps_the_routines_that_use_it(client, daniel) -> None:
    own = await _own(client, daniel)
    id = uuid4()
    body = _routine(_line(None, custom_exercise_id=own["id"]))
    await _put(client, daniel, body, id)

    url = f"{GYM}/exercises/{own['id']}"
    assert (await client.delete(url, headers=daniel)).status_code == 204
    assert (await client.delete(url, headers=daniel)).status_code == 204

    listed = (await client.get(f"{GYM}/exercises", headers=daniel)).json()
    assert listed["custom"] == []
    [routine] = await _routines(client, daniel)
    assert routine["exercises"][0]["name"] == "Remo casero"
    # The routine can still be edited, but no other one can start using it.
    assert (await _put(client, daniel, {**body, "name": "Espalda"}, id)).status_code == 200
    assert (await _put(client, daniel, {**body, "weekday": 3})).status_code == 422
    assert (await client.patch(url, json={"name": "X"}, headers=daniel)).status_code == 404


@pytest.mark.asyncio
async def test_a_key_dropped_from_the_catalog_does_not_break_the_routine(
    client, daniel, monkeypatch
) -> None:
    id = uuid4()
    await _put(client, daniel, _routine(), id)
    monkeypatch.setattr(gym_service, "load_catalog", dict)

    [routine] = await _routines(client, daniel)
    assert routine["exercises"][0]["name"] == SQUAT
    assert (await _put(client, daniel, _routine(name="Otra"), id)).status_code == 200


@pytest.mark.asyncio
async def test_exercises_lists_the_catalog_and_the_own_ones(client, daniel) -> None:
    own = await _own(client, daniel)
    changed = await client.patch(
        f"{GYM}/exercises/{own['id']}",
        json={"name": "Remo con maleta", "secondary_muscles": []},
        headers=daniel,
    )
    assert changed.json() == {**own, "name": "Remo con maleta", "secondary_muscles": []}

    listed = (await client.get(f"{GYM}/exercises", headers=daniel)).json()
    assert listed["custom"] == [changed.json()]
    assert len(listed["catalog"]) >= 940
    squat = next(e for e in listed["catalog"] if e["key"] == SQUAT)
    assert (squat["name"], squat["primary_muscles"]) == ("Sentadilla con barra", ["quadriceps"])
    assert (squat["drawing"], squat["poses"]) == ("squat", 2)
    assert "instructions" not in squat


@pytest.mark.asyncio
async def test_the_guide_of_an_exercise(client, daniel) -> None:
    guide = await client.get(f"{GYM}/exercises/{SQUAT}/guide", headers=daniel)
    assert guide.status_code == 200
    assert guide.json()["instructions"] and guide.json()["tips"]


@pytest.mark.asyncio
@pytest.mark.parametrize("key", ["Zottman_Curl", "no-such-exercise"])
async def test_an_exercise_without_a_guide_answers_404(client, daniel, key: str) -> None:
    guide = await client.get(f"{GYM}/exercises/{key}/guide", headers=daniel)
    assert guide.status_code == 404


@pytest.mark.asyncio
async def test_a_routine_takes_a_repdb_exercise(client, daniel) -> None:
    saved = await _put(client, daniel, _routine(_line("repdb-kettlebell-squat")))
    assert saved.status_code == 200
    [line] = saved.json()["exercises"]
    assert (line["exercise_key"], line["name"]) == (
        "repdb-kettlebell-squat", "Sentadilla con kettlebell"
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "changes",
    [
        {"name": "  "}, {"primary_muscle": "wings"}, {"secondary_muscles": ["wings"]},
        {"equipment": "rocket"}, {"measure": "miles"}, {"name": None},
    ],
)
async def test_an_own_exercise_uses_the_known_lists(client, daniel, changes) -> None:
    own = await _own(client, daniel)
    changed = await client.patch(
        f"{GYM}/exercises/{own['id']}", json=changes, headers=daniel
    )
    assert changed.status_code == 422


@pytest.mark.asyncio
async def test_the_weight_unit_starts_in_pounds_and_is_one_row(
    client, db_session, daniel
) -> None:
    url = f"{GYM}/settings"
    assert (await client.get(url, headers=daniel)).json() == {"weight_unit": "lb"}
    for _ in range(2):
        saved = await client.put(url, json={"weight_unit": "kg"}, headers=daniel)
        assert saved.json() == {"weight_unit": "kg"}
    assert (await client.get(url, headers=daniel)).json() == {"weight_unit": "kg"}
    assert await db_session.scalar(select(func.count()).select_from(GymSettings)) == 1
    bad = await client.put(url, json={"weight_unit": "stone"}, headers=daniel)
    assert bad.status_code == 422


@pytest.mark.asyncio
async def test_two_members_never_see_each_other(client, daniel, ana) -> None:
    """Both are admins of the same household: a role opens nothing here."""
    routine_id = uuid4()
    own = await _own(client, daniel)
    await _put(client, daniel, _routine(), routine_id)
    await client.put(f"{GYM}/settings", json={"weight_unit": "kg"}, headers=daniel)
    before = await _routines(client, daniel)

    assert await _routines(client, ana) == []
    assert (await client.get(f"{GYM}/exercises", headers=ana)).json()["custom"] == []
    assert (await client.get(f"{GYM}/settings", headers=ana)).json() == {"weight_unit": "lb"}

    exercise_url = f"{GYM}/exercises/{own['id']}"
    routine_url = f"{GYM}/routines/{routine_id}"
    answers = [
        await client.patch(exercise_url, json={"name": "X"}, headers=ana),
        await client.delete(exercise_url, headers=ana),
        await client.put(routine_url, json=_routine(name="X", weekday=5), headers=ana),
        await client.delete(routine_url, headers=ana),
        await client.delete(f"{GYM}/routines/{uuid4()}", headers=ana),
    ]
    assert [(a.status_code, a.json()["type"]) for a in answers] == [(404, "not_found")] * 5
    assert await _routines(client, daniel) == before


@pytest.mark.asyncio
async def test_gym_does_not_exist_without_the_hub(client, db_session, daniel) -> None:
    await set_hub_access(db_session, "daniel@example.com", False)
    for path in ("exercises", "routines", "settings"):
        assert (await client.get(f"{GYM}/{path}", headers=daniel)).status_code == 404


@pytest.mark.asyncio
@pytest.mark.parametrize("both", [True, False])
async def test_the_database_wants_exactly_one_kind_of_exercise(
    client, db_session, daniel, both
) -> None:
    own = await _own(client, daniel)
    saved = await _put(client, daniel, _routine())
    member = await db_session.scalar(select(HouseholdMember))
    db_session.add(
        GymRoutineExercise(
            id=new_id(), household_id=member.household_id, member_id=member.id,
            routine_id=saved.json()["id"], position=9, sets=1, failure_sets=0,
            exercise_key=SQUAT if both else None,
            custom_exercise_id=own["id"] if both else None,
        )
    )
    with pytest.raises(IntegrityError, match="ck_gym_routine_exercise_one_source"):
        await db_session.flush()
