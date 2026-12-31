"""Gym's progress. Invented trainings, and every figure worked out by hand."""

from datetime import date
from typing import Any
from uuid import uuid4

import pytest
from httpx import AsyncClient

from family_api.services import gym_stats

from .test_gym import GYM, PRESS, SQUAT, Headers, _own, ana, daniel
from .test_gym_sessions import PLANK, _exercise, _open, _problem, _save, _session, _set
from .test_personal_hub_access import set_hub_access

__all__ = ["ana", "daniel"]

# Trains the chest, and helps with shoulders and triceps.
LB_90, LB_115 = 40823, 52163


@pytest.fixture(autouse=True)
def _today(monkeypatch) -> None:
    """A Wednesday. The sessions start on Monday the 2nd."""
    monkeypatch.setattr(gym_stats, "today_in", lambda timezone: date(2026, 3, 11))


async def _read(client: AsyncClient, headers: Headers, path: str) -> Any:
    answer = await client.get(f"{GYM}/{path}", headers=headers)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _muscles(week: dict[str, Any]) -> dict[str, float]:
    return {one["muscle"]: one["sets"] for one in week["muscles"]}


async def test_the_weeks_with_what_each_muscle_did(client, daniel) -> None:
    own = await _own(client, daniel, primary_muscle="chest", secondary_muscles=["biceps"])
    await _save(client, daniel, _session(
        _exercise(
            _set(200_000, 8, kind="warmup"), _set(), _set(), _set(kind="drop"),
            _set(done=False), key=PRESS,
        ),
        day=0,
    ))
    # Sunday is still that week.
    await _save(client, daniel, _session(
        _exercise(_set(), _set(), _set(), key=None, custom_exercise_id=own["id"]), day=6,
    ))
    await _save(client, daniel, _session(_exercise(_set(), key=PRESS), day=7))
    await _save(client, daniel, _open(_exercise(_set(), key=PRESS), day=8))
    # Before the weeks that were asked for.
    await _save(client, daniel, _session(_exercise(_set(), key=PRESS), day=-8))

    weeks = (await _read(client, daniel, "progress?weeks=3"))["weeks"]
    assert [(w["starts_on"], w["sessions"]) for w in weeks] == [
        ("2026-02-23", 0), ("2026-03-02", 2), ("2026-03-09", 1),
    ]
    assert _muscles(weeks[0]) == {}
    # Press 2 and the own one 3; what helps, half of its own.
    assert _muscles(weeks[1]) == {"chest": 5, "biceps": 1.5, "shoulders": 1, "triceps": 1}
    assert _muscles(weeks[2]) == {"chest": 1, "shoulders": 0.5, "triceps": 0.5}


async def test_twelve_weeks_and_none_missing(client, daniel) -> None:
    progress = await _read(client, daniel, "progress")
    assert [w["starts_on"] for w in progress["weeks"]][::11] == ["2025-12-22", "2026-03-09"]
    assert all((w["sessions"], w["muscles"]) == (0, []) for w in progress["weeks"])
    assert progress["records"] == []


@pytest.mark.parametrize("weeks", ["0", "53", "x"])
async def test_weeks_that_make_no_sense(client, daniel, weeks) -> None:
    answer = await client.get(f"{GYM}/progress?weeks={weeks}", headers=daniel)
    assert answer.status_code == 422


async def test_the_recent_records_are_the_ones_of_each_session(client, daniel) -> None:
    ids = [uuid4() for _ in range(4)]
    plan = [(-40, LB_90, 8), (0, LB_115, 6), (1, LB_90, 8), (2, LB_90, 9)]
    saved = [
        await _save(
            client, daniel,
            _session(
                _exercise(_set(300_000, 8, kind="warmup"), _set(weight, reps)), day=day
            ),
            id,
        )
        for id, (day, weight, reps) in zip(ids, plan, strict=True)
    ]
    records = (await _read(client, daniel, "progress?weeks=2"))["records"]

    # The one of before the two weeks counts as what was beaten, and is not listed.
    assert [(r["session_id"], r["performed_on"]) for r in records] == [
        (str(ids[3]), "2026-03-04"), (str(ids[1]), "2026-03-02"),
    ]
    assert [[b["kind"] for b in r["bests"]] for r in records] == [
        ["reps"], ["weight", "one_rep_max"],
    ]
    # The same rule when it is finished.
    for record, answer in ((records[0], saved[3]), (records[1], saved[1])):
        [then] = answer.json()["records"]
        assert {**then, "session_id": record["session_id"],
                "performed_on": record["performed_on"]} == record


async def test_the_progress_of_an_exercise(client, daniel) -> None:
    for day, sets in (
        (0, [_set(150_000, 5, kind="warmup"), _set(90_000, 8), _set(80_000, 12)]),
        (2, [_set(60_000, 15)]),
        (4, [_set(115_000, 6), _set(90_000, 9), _set(200_000, 1, done=False)]),
        (5, [_set(done=False)]),
    ):
        await _save(client, daniel, _session(_exercise(*sets), day=day))
    await _save(client, daniel, _open(_exercise(_set(300_000, 5)), day=8))
    await _save(client, daniel, _session(_exercise(_set(400_000, 5), key=PRESS), day=6))

    progress = await _read(client, daniel, f"exercises/{SQUAT}/progress")

    assert progress["measured_by"] == "weight"
    assert [
        (s["performed_on"], s["best"]["weight_g"], s["best"]["reps"], s["estimated_1rm_g"])
        for s in progress["sessions"]
    ] == [
        # 90 × 38/30 = 114 and 80 × 42/30 = 112.
        ("2026-03-02", 90_000, 8, 114_000),
        ("2026-03-04", 60_000, 15, None),
        ("2026-03-06", 115_000, 6, 138_000),
    ]
    assert [(s["weight_g"], s["reps"]) for s in progress["sessions"][2]["sets"]] == [
        (115_000, 6), (90_000, 9),
    ]
    assert [
        (r["kind"], r["weight_g"], r["reps"], r["estimated_1rm_g"], r["performed_on"])
        for r in progress["records"]
    ] == [
        ("weight", 115_000, 6, None, "2026-03-06"),
        ("one_rep_max", 115_000, 6, 138_000, "2026-03-06"),
        ("reps", 115_000, 6, None, "2026-03-06"),
        ("reps", 90_000, 9, None, "2026-03-06"),
        ("reps", 80_000, 12, None, "2026-03-02"),
        ("reps", 60_000, 15, None, "2026-03-04"),
    ]


async def test_without_weight_it_goes_by_reps_and_in_time_by_seconds(client, daniel) -> None:
    own = await _own(client, daniel)
    mine = {"key": None, "custom_exercise_id": own["id"]}
    for day, reps, seconds in ((0, 10, 40), (1, 12, 55)):
        await _save(client, daniel, _session(
            _exercise(_set(None, reps), **mine),
            _exercise(_set(None, None, seconds=seconds), key=PLANK), day=day,
        ))
    bare = await _read(client, daniel, f"exercises/{own['id']}/progress")
    timed = await _read(client, daniel, f"exercises/{PLANK}/progress")

    assert (bare["measured_by"], [s["best"]["reps"] for s in bare["sessions"]]) == (
        "reps", [10, 12]
    )
    assert (timed["measured_by"], [s["best"]["seconds"] for s in timed["sessions"]]) == (
        "seconds", [40, 55]
    )
    assert [(r["kind"], r["reps"]) for r in bare["records"]] == [("reps", 12)]
    assert [(r["kind"], r["seconds"]) for r in timed["records"]] == [("seconds", 55)]


async def test_an_exercise_nobody_trained_yet(client, daniel) -> None:
    progress = await _read(client, daniel, f"exercises/{SQUAT}/progress")
    assert (progress["sessions"], progress["records"]) == ([], [])


async def test_the_unit_changes_no_figure(client, daniel) -> None:
    for day, weight in ((0, LB_90), (1, LB_115)):
        await _save(client, daniel, _session(_exercise(_set(weight, 8)), day=day))

    async def both() -> list[Any]:
        return [
            await _read(client, daniel, path)
            for path in ("progress", f"exercises/{SQUAT}/progress")
        ]

    before = await both()
    await client.put(f"{GYM}/settings", json={"weight_unit": "kg"}, headers=daniel)
    assert await both() == before


async def test_the_card_of_an_exercise(client, daniel) -> None:
    card = await _read(client, daniel, f"exercises/{SQUAT}")
    assert (card["exercise_key"], card["custom_exercise_id"]) == (SQUAT, None)
    assert (card["name"], card["measure"], card["equipment"]) == (
        "Sentadilla con barra", "reps", "barbell"
    )
    assert (card["primary_muscles"], card["drawing"], card["poses"]) == (
        ["quadriceps"], "squat", 2
    )
    assert card["instructions"] and card["tips"]
    # Nothing in English gets to the screen.
    assert "name_en" not in card


async def test_a_card_without_drawing_nor_instructions(client, daniel) -> None:
    own = await _own(client, daniel)
    # What was trained still opens after archiving it.
    await client.delete(f"{GYM}/exercises/{own['id']}", headers=daniel)
    for ref, name in (("Zottman_Curl", None), (own["id"], "Remo casero")):
        card = await _read(client, daniel, f"exercises/{ref}")
        assert (card["drawing"], card["poses"], card["instructions"], card["tips"]) == (
            None, 0, [], []
        )
        assert name is None or card["name"] == name
    assert (card["exercise_key"], card["custom_exercise_id"]) == (None, own["id"])
    assert (card["primary_muscles"], card["secondary_muscles"]) == (["lats"], ["biceps"])


async def test_two_members_never_see_each_others_progress(client, daniel, ana) -> None:
    own = await _own(client, daniel)
    for day, weight in ((0, 50_000), (1, 60_000)):
        await _save(client, daniel, _session(
            _exercise(_set(weight)),
            _exercise(_set(weight), key=None, custom_exercise_id=own["id"]), day=day,
        ))

    hers = await _read(client, ana, "progress")
    assert hers["records"] == [] and not any(w["sessions"] for w in hers["weeks"])
    assert not any(w["muscles"] for w in hers["weeks"])
    assert (await _read(client, ana, f"exercises/{SQUAT}/progress"))["sessions"] == []
    # His exercise is, for her, like one that does not exist.
    for ref in (own["id"], str(uuid4()), "Nope"):
        for path in (ref, f"{ref}/progress"):
            answer = await client.get(f"{GYM}/exercises/{path}", headers=ana)
            assert _problem(answer) == (404, "not_found")
    # And her heavier lift takes no record from him.
    await _save(client, ana, _session(_exercise(_set(300_000)), day=0))
    assert len((await _read(client, daniel, "progress"))["records"]) == 2


async def test_no_progress_without_the_hub(client, db_session, daniel) -> None:
    await set_hub_access(db_session, "daniel@example.com", False)
    for path in ("progress", f"exercises/{SQUAT}", f"exercises/{SQUAT}/progress"):
        assert (await client.get(f"{GYM}/{path}", headers=daniel)).status_code == 404
