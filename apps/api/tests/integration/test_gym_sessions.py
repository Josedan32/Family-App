"""Gym sessions: what a member trained. Private, and saved whole every time."""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select

from family_api.config import get_settings
from family_api.db.models.gym import GymSession, GymSessionExercise, GymSet
from family_api.db.models.household import HouseholdMember
from family_api.db.models.user import User
from family_api.db.session import engine_for, session_factory_for
from family_api.services import gym as gym_service
from family_api.services import gym_sessions as session_service

from .test_gym import (
    GYM,
    PRESS,
    SQUAT,
    Headers,
    _line,
    _own,
    _put,
    _routine,
    _routines,
    ana,
    daniel,
)
from .test_personal_hub_access import set_hub_access

__all__ = ["ana", "daniel"]

PLANK = "Plank"
MONDAY = datetime(2026, 3, 2, 18, 0, tzinfo=UTC)


def _set(weight_g: int | None = 40000, reps: int | None = 8, **changes: Any) -> dict[str, Any]:
    return {
        "kind": "working", "weight_g": weight_g, "reps": reps, "seconds": None,
        "rir": None, "target_min": 8, "target_max": 12, "to_failure": False, "done": True,
        **changes,
    }


def _exercise(*sets: dict[str, Any], key: str | None = SQUAT, **changes: Any) -> dict[str, Any]:
    return {
        "exercise_key": key, "custom_exercise_id": None, "rir_min": 1, "rir_max": 2,
        "rest_seconds": 120, "note": "Pausa abajo", "skipped": False, "sets": list(sets),
        **changes,
    }


def _session(*exercises: dict[str, Any], day: int = 0, **changes: Any) -> dict[str, Any]:
    """Finished, an hour long, `day` days after a Monday."""
    start = MONDAY + timedelta(days=day)
    return {
        "revision": 0, "routine_id": None, "name": "Pierna", "started_at": start.isoformat(),
        "finished_at": (start + timedelta(hours=1)).isoformat(), "notes": None,
        "exercises": list(exercises) or [_exercise(_set())], **changes,
    }


def _open(*exercises: dict[str, Any], **changes: Any) -> dict[str, Any]:
    return _session(*exercises, finished_at=None, **changes)


async def _save(client: AsyncClient, headers: Headers, body: dict, id: object = None) -> Any:
    return await client.put(f"{GYM}/sessions/{id or uuid4()}", json=body, headers=headers)


async def _get(client: AsyncClient, headers: Headers, path: object = "") -> Any:
    return await client.get(f"{GYM}/sessions{path}", headers=headers)


def _problem(response: Any) -> tuple[int, str]:
    return response.status_code, response.json()["type"]


async def test_a_session_comes_back_whole_and_in_order(client, daniel) -> None:
    id = uuid4()
    routine_id = uuid4()
    await _put(client, daniel, _routine(), routine_id)
    sent = _open(
        _exercise(
            _set(20000, 12, kind="warmup", target_min=12, target_max=12),
            _set(40000, 8, rir=2), _set(42500, 6, target_min=6, target_max=8, to_failure=True),
            _set(30000, 10, kind="drop", done=False), _set(None, None, done=False),
        ),
        _exercise(_set(None, None, seconds=45), key=PLANK, note=None),
        _exercise(_set(done=False), key=PRESS, skipped=True),
        routine_id=str(routine_id), notes="Buen día",
    )
    saved = await _save(client, daniel, sent, id)

    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert (await _get(client, daniel, f"/{id}")).json() == body
    assert (body["id"], body["revision"], body["performed_on"]) == (str(id), 1, "2026-03-02")
    assert (body["name"], body["notes"], body["routine_id"]) == (
        "Pierna", "Buen día", str(routine_id)
    )
    assert body["finished_at"] is None
    assert [
        {field: got[field] for field in line}
        for got, line in zip(body["exercises"], sent["exercises"], strict=True)
    ] == sent["exercises"]
    assert [(e["name"], e["measure"], e["equipment"]) for e in body["exercises"]] == [
        ("Sentadilla con barra", "reps", "barbell"),
        ("Plancha abdominal", "time", "body_only"),
        ("Press de banca con barra", "reps", "barbell"),
    ]


async def test_a_put_replaces_the_whole_session(client, db_session, daniel) -> None:
    id = uuid4()
    await _save(client, daniel, _open(_exercise(_set(), _set()), _exercise(key=PRESS)), id)
    changed = await _save(
        client, daniel, _open(_exercise(_set(None, 5), key=PRESS), name="Pecho", revision=1), id
    )

    assert changed.status_code == 200
    assert (changed.json()["revision"], changed.json()["name"]) == (2, "Pecho")
    for table, rows in ((GymSession, 1), (GymSessionExercise, 1), (GymSet, 1)):
        assert await db_session.scalar(select(func.count()).select_from(table)) == rows


async def test_an_old_revision_conflicts_and_changes_nothing(client, daniel) -> None:
    id = uuid4()
    await _save(client, daniel, _open(), id)
    await _save(client, daniel, _open(_exercise(_set(), _set()), revision=1), id)
    before = (await _get(client, daniel, f"/{id}")).json()

    for revision in (0, 1, 3):
        late = await _save(client, daniel, _open(name="Otra", revision=revision), id)
        assert _problem(late) == (409, "session_changed")
    assert (await _get(client, daniel, f"/{id}")).json() == before


async def test_repeating_saved_content_is_ok_even_with_an_old_revision(
    client, db_session, daniel
) -> None:
    id = uuid4()
    body = _open(_exercise(_set(), _set(None, None, done=False)))
    first = await _save(client, daniel, body, id)
    again = await _save(client, daniel, body, id)
    assert (again.status_code, again.json()) == (200, first.json())

    await _save(client, daniel, {**body, "name": "Otra", "revision": 1}, id)
    repeated = await _save(client, daniel, {**body, "name": "Otra", "revision": 0}, id)
    assert (repeated.status_code, repeated.json()["revision"]) == (200, 2)
    assert await db_session.scalar(select(func.count()).select_from(GymSet)) == 2


async def test_a_deleted_session_does_not_come_back(client, db_session, daniel) -> None:
    id = uuid4()
    await _save(client, daniel, _open(), id)
    assert (await client.delete(f"{GYM}/sessions/{id}", headers=daniel)).status_code == 204

    assert _problem(await _get(client, daniel, f"/{id}")) == (404, "not_found")
    assert await db_session.scalar(select(func.count()).select_from(GymSet)) == 0
    # Another screen that still had it open.
    assert _problem(await _save(client, daniel, _open(revision=1), id)) == (404, "not_found")


async def test_only_one_session_can_be_unfinished(client, daniel, ana) -> None:
    first, second = uuid4(), uuid4()
    assert (await _get(client, daniel, "/active")).json() is None
    opened = await _save(client, daniel, _open(), first)
    assert (await _get(client, daniel, "/active")).json() == opened.json()

    taken = await _save(client, daniel, _open(), second)
    assert _problem(taken) == (409, "session_in_progress")
    assert (await _get(client, daniel, f"/{second}")).status_code == 404
    # A finished one, and someone else's, do not get in the way.
    assert (await _save(client, daniel, _session(day=-1), second)).status_code == 200
    assert (await _save(client, ana, _open())).status_code == 200
    reopened = await _save(client, daniel, _open(day=-1, revision=1), second)
    assert _problem(reopened) == (409, "session_in_progress")

    assert (await _save(client, daniel, _session(revision=1), first)).status_code == 200
    assert (await _get(client, daniel, "/active")).json() is None
    assert (await _save(client, daniel, _open())).status_code == 200


async def test_the_routine_does_not_change_past_sessions(client, daniel) -> None:
    routine_id, id = uuid4(), uuid4()
    await _put(client, daniel, _routine(), routine_id)
    await _save(client, daniel, _session(routine_id=str(routine_id)), id)
    before = (await _get(client, daniel, f"/{id}")).json()

    await _put(client, daniel, _routine(_line(PRESS, sets=9), name="Pecho"), routine_id)
    assert (await _get(client, daniel, f"/{id}")).json() == before
    await client.delete(f"{GYM}/routines/{routine_id}", headers=daniel)
    assert (await _get(client, daniel, f"/{id}")).json() == before
    # And one that was trained without a connection can still arrive.
    late = await _save(client, daniel, _session(routine_id=str(routine_id), day=1))
    assert late.status_code == 200


@pytest.mark.parametrize(
    ("started_at", "day"),
    [
        ("2026-03-03T04:00:00Z", "2026-03-02"),  # 11 p. m. in Bogotá.
        ("2026-03-02T23:00:00-05:00", "2026-03-02"),
        ("2026-03-03T05:00:00Z", "2026-03-03"),  # Midnight.
    ],
)
async def test_the_day_is_the_one_of_the_household(client, daniel, started_at, day) -> None:
    saved = await _save(client, daniel, _open(started_at=started_at))
    assert saved.json()["performed_on"] == day


async def test_the_history_goes_from_newest_to_oldest_by_pages(client, daniel) -> None:
    for day in (3, 1, 4, 0, 2):
        await _save(client, daniel, _session(name=f"Día {day}", day=day))
    # The same day, later.
    evening = (MONDAY + timedelta(days=2, hours=5)).isoformat()
    await _save(
        client, daniel, _session(name="Noche", started_at=evening, finished_at=evening)
    )
    await _save(client, daniel, _open(name="Abierto", day=9))

    names: list[str] = []
    cursor = ""
    while True:
        page = (await _get(client, daniel, f"?limit=2{cursor}")).json()
        names += [item["name"] for item in page["items"]]
        if page["next_cursor"] is None:
            break
        cursor = f"&cursor={page['next_cursor']}"
    assert names == ["Día 4", "Día 3", "Noche", "Día 2", "Día 1", "Día 0"]
    whole = (await _get(client, daniel)).json()
    assert [item["name"] for item in whole["items"]] == names


async def test_the_history_counts_and_has_no_detail(client, daniel) -> None:
    await _save(
        client, daniel,
        _session(_exercise(_set(), _set(done=False)), _exercise(_set(), key=PRESS)),
    )
    [item] = (await _get(client, daniel)).json()["items"]
    assert (item["exercise_count"], item["done_sets"]) == (2, 2)
    assert "exercises" not in item


@pytest.mark.parametrize("cursor", ["nope", "MjAyNi0wMy0wMnx4", ""])
async def test_a_malformed_cursor_is_rejected(client, daniel, cursor) -> None:
    assert (await _get(client, daniel, f"?cursor={cursor}")).status_code == 422


@pytest.mark.parametrize(
    "changes",
    [
        {"name": " "},
        {"started_at": "2026-03-02T18:00:00"},
        {"finished_at": "2026-03-02T17:00:00Z"},
        {"revision": -1},
        {"exercises": [_exercise(_set(40000.5))]},
        {"exercises": [_exercise(_set(-1))]},
        {"exercises": [_exercise(_set(seconds=30))]},
        {"exercises": [_exercise(_set(kind="rest"))]},
        {"exercises": [_exercise(_set(rir=11))]},
        {"exercises": [_exercise(key=None)]},
        {"exercises": [_exercise(custom_exercise_id=str(uuid4()))]},
        {"exercises": [_exercise(_set(target_min=12, target_max=8))]},
    ],
)
async def test_a_session_that_makes_no_sense_is_rejected(client, daniel, changes) -> None:
    assert (await _save(client, daniel, _session(**changes))).status_code == 422
    assert (await _get(client, daniel)).json()["items"] == []


async def test_one_unknown_exercise_saves_nothing(client, daniel, ana) -> None:
    hers = await _own(client, ana)
    id = uuid4()
    for bad in (
        _exercise(key="Nope"), _exercise(key=None, custom_exercise_id=hers["id"]),
    ):
        saved = await _save(client, daniel, _open(_exercise(_set()), bad), id)
        assert _problem(saved) == (422, "unknown_exercise")
    assert (await _get(client, daniel, f"/{id}")).status_code == 404


async def test_what_was_trained_offline_arrives_after_archiving_the_exercise(
    client, daniel, monkeypatch
) -> None:
    own = await _own(client, daniel, measure="time")
    await _put(client, daniel, _routine())
    await client.delete(f"{GYM}/exercises/{own['id']}", headers=daniel)
    for service in (gym_service, session_service):
        monkeypatch.setattr(service, "load_catalog", dict)

    saved = await _save(
        client, daniel,
        _session(_exercise(_set()), _exercise(key=None, custom_exercise_id=own["id"])),
    )
    assert saved.status_code == 200, saved.text
    assert [e["name"] for e in saved.json()["exercises"]] == [SQUAT, "Remo casero"]


async def test_two_members_never_see_each_other(client, daniel, ana) -> None:
    """Both are admins of the same household: a role opens nothing here."""
    id, routine_id = uuid4(), uuid4()
    await _put(client, daniel, _routine(), routine_id)
    await _put(client, ana, _routine())
    await _save(client, daniel, _session(), id)
    before = (await _get(client, daniel, f"/{id}")).json()

    assert (await _get(client, ana)).json() == {"items": [], "next_cursor": None}
    assert (await _get(client, ana, "/active")).json() is None
    [hers] = await _routines(client, ana)
    assert hers["exercises"][0]["last_time"] is None
    answers = [
        await _get(client, ana, f"/{id}"),
        await _save(client, ana, _session(name="X"), id),
        await _save(client, ana, _session(name="X", revision=1), id),
        # Not even the same content tells her that it exists.
        await _save(client, ana, _session(), id),
        await client.delete(f"{GYM}/sessions/{id}", headers=ana),
        await _save(client, ana, _session(routine_id=str(routine_id))),
        await _save(client, ana, _session(routine_id=str(uuid4()))),
    ]
    assert [_problem(a) for a in answers] == [(404, "not_found")] * 7
    assert (await _get(client, daniel, f"/{id}")).json() == before


async def test_sessions_do_not_exist_without_the_hub(client, db_session, daniel) -> None:
    await set_hub_access(db_session, "daniel@example.com", False)
    for path in ("", "/active", f"/{uuid4()}"):
        assert (await _get(client, daniel, path)).status_code == 404


async def test_routines_carry_the_sets_of_the_last_time_in_any_routine(client, daniel) -> None:
    await _put(client, daniel, _routine(_line(SQUAT), _line(PRESS)))
    await _save(client, daniel, _session(_exercise(_set(40000, 8)), day=0))
    await _save(
        client, daniel,
        _session(
            _exercise(
                _set(20000, 12, kind="warmup"), _set(45000, 6, rir=1), _set(done=False)
            ),
            day=2,
        ),
    )
    # Planned but not done, and still open: neither is a last time.
    await _save(client, daniel, _session(_exercise(_set(done=False)), day=3))
    await _save(client, daniel, _open(_exercise(_set(90000, 9)), day=4))

    [routine] = await _routines(client, daniel)
    squat, press = routine["exercises"]
    assert press["last_time"] is None
    assert squat["last_time"]["performed_on"] == "2026-03-04"
    assert [(s["kind"], s["weight_g"], s["reps"], s["rir"]) for s in squat["last_time"]["sets"]] \
        == [("warmup", 20000, 12, None), ("working", 45000, 6, 1)]


async def test_a_session_carries_the_time_before_it(client, daniel) -> None:
    """An exercise added to the session may be in no routine."""
    own = await _own(client, daniel)
    mine = {"key": None, "custom_exercise_id": own["id"]}
    first, second = uuid4(), uuid4()
    for id, day, weight in ((first, 0, 10000), (second, 2, 12000)):
        await _save(client, daniel, _session(_exercise(_set(weight), **mine), day=day), id)
    opened = await _save(client, daniel, _open(_exercise(**mine), day=4))

    [line] = opened.json()["exercises"]
    assert [s["weight_g"] for s in line["last_time"]["sets"]] == [12000]
    [line] = (await _get(client, daniel, f"/{second}")).json()["exercises"]
    assert [s["weight_g"] for s in line["last_time"]["sets"]] == [10000]
    [line] = (await _get(client, daniel, f"/{first}")).json()["exercises"]
    assert line["last_time"] is None


async def _records(client: AsyncClient, headers: Headers, *sets: dict, day: int = 5) -> list:
    saved = await _save(client, headers, _session(_exercise(*sets), day=day))
    return [(r["weight_g"], r["reps"], r["seconds"]) for r in saved.json()["records"]]


@pytest.mark.parametrize(
    ("before", "now", "record"),
    [
        ([], [_set(50000, 8)], []),  # The first time is not celebrated.
        ([_set(50000, 8)], [_set(52500, 8)], [(52500, 8, None)]),
        ([_set(50000, 8)], [_set(52500, 9)], [(52500, 9, None)]),
        # Fewer reps, and still the heaviest: 90 × 8 to 115 × 6, in pounds.
        ([_set(40823, 8)], [_set(52163, 6)], [(52163, 6, None)]),
        ([_set(50000, 8)], [_set(50000, 9)], [(50000, 9, None)]),
        ([_set(50000, 8)], [_set(50000, 8)], []),
        # More than one of them, but someone lifted heavier for as many reps.
        ([_set(50000, 5), _set(60000, 8)], [_set(55000, 6)], []),
        ([_set(50000, 10), _set(60000, 5)], [_set(55000, 10)], [(55000, 10, None)]),
        # One per exercise: the heaviest.
        ([_set(50000, 8)], [_set(52500, 8), _set(55000, 8)], [(55000, 8, None)]),
        # Without a weight, more reps or more seconds.
        ([_set(None, 10)], [_set(None, 11)], [(None, 11, None)]),
        ([_set(0, 10)], [_set(None, 10)], []),
        ([_set(None, None, seconds=40)], [_set(None, None, seconds=45)], [(None, None, 45)]),
        ([_set(None, 10)], [_set(None, None, seconds=45)], []),
        ([_set(20000, 10)], [_set(None, 20)], []),
        # Only working sets that were done.
        ([_set(50000, 8)], [_set(60000, 8, kind="warmup"), _set(60000, 8, kind="drop")], []),
        ([_set(50000, 8)], [_set(60000, 8, done=False)], []),
        ([_set(90000, 8, kind="drop"), _set(50000, 8)], [_set(55000, 8)], [(55000, 8, None)]),
        ([_set(90000, 8, kind="warmup")], [_set(95000, 8)], []),
    ],
)
async def test_records(client, daniel, before, now, record) -> None:
    if before:
        await _save(client, daniel, _session(_exercise(*before)))
    assert await _records(client, daniel, *now) == record


async def test_records_are_read_and_not_stored(client, daniel) -> None:
    first, second = uuid4(), uuid4()
    await _save(client, daniel, _session(_exercise(_set(50000, 8))), first)
    await _save(client, daniel, _session(_exercise(_set(55000, 8)), day=1), second)
    later = _session(_exercise(_set(99000, 8)), day=2)
    await _save(client, daniel, later)

    async def record() -> list[dict]:
        return (await _get(client, daniel, f"/{second}")).json()["records"]

    # What came after does not take it away.
    assert await record() == [{
        "exercise_key": SQUAT, "custom_exercise_id": None, "name": "Sentadilla con barra",
        "weight_g": 55000, "reps": 8, "seconds": None,
        # 55 × 38/30 is 69.666.
        "bests": [
            {"kind": "weight", "weight_g": 55000, "reps": 8, "seconds": None,
             "estimated_1rm_g": None},
            {"kind": "one_rep_max", "weight_g": 55000, "reps": 8, "seconds": None,
             "estimated_1rm_g": 69666},
        ],
    }]
    await _save(client, daniel, _session(_exercise(_set(60000, 8)), revision=1), first)
    assert await record() == []


async def test_an_unfinished_session_has_no_records_yet(client, daniel) -> None:
    await _save(client, daniel, _session(_exercise(_set(50000, 8))))
    opened = await _save(client, daniel, _open(_exercise(_set(55000, 8)), day=1))
    assert opened.json()["records"] == []


@pytest.mark.parametrize(
    ("sets", "grams"),
    [
        ([_set(100000, 1)], 100000),
        ([_set(90000, 10), _set(100000, 5)], 120000),  # 90 × (1 + 10/30)
        ([_set(50001, 7)], 61667),  # Whole grams, rounded down.
        ([_set(100000, 13)], None),  # Too many reps to say.
        ([_set(None, 10)], None),
        ([_set(100000, 5, kind="warmup")], None),
        ([_set(100000, 5, done=False)], None),
        ([_set(20000, None, seconds=30)], None),
    ],
)
async def test_the_estimated_one_rep_max(client, daniel, sets, grams) -> None:
    saved = await _save(client, daniel, _session(_exercise(*sets)))
    assert saved.json()["exercises"][0]["estimated_1rm_g"] == grams


async def test_the_same_save_sent_twice_at_once_leaves_one(seeded_invite) -> None:
    """Two requests of a phone with bad signal, in parallel and really committed."""
    engine = engine_for(get_settings().test_database_url)
    factory = session_factory_for(engine)
    id = uuid4()
    line = {**_exercise(), "sets": [_set(), _set()]}

    async def attempt() -> int:
        async with factory() as session:
            member = await session.scalar(
                select(HouseholdMember).join(User).where(User.email == "admin-conc@example.com")
            )
            assert member is not None
            saved = await session_service.save_session(
                session, member, id, revision=0,
                fields={
                    "routine_id": None, "name": "Pierna", "started_at": MONDAY,
                    "finished_at": None, "notes": None,
                },
                lines=[{**line, "sets": [dict(one) for one in line["sets"]]}],
            )
            revision = saved.revision
            await session.commit()
            return revision

    assert await asyncio.gather(*(attempt() for _ in range(4))) == [1] * 4
    async with factory() as session:
        count = select(func.count()).select_from(GymSet)
        assert await session.scalar(count.join(GymSessionExercise).where(
            GymSessionExercise.session_id == id
        )) == 2
    await engine.dispose()
