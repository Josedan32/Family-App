"""What a member trained. Everything is the caller's own.

A session is saved whole. Records, the last time and the estimated one rep max
are worked out when they are read: a corrected session corrects them too.
"""

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any, NamedTuple
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import delete, func, literal, select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from family_api.cursors import decode_place, encode_place
from family_api.db.models.gym import (
    GymCustomExercise,
    GymRoutine,
    GymRoutineExercise,
    GymSession,
    GymSessionExercise,
    GymSet,
)
from family_api.db.models.household import Household, HouseholdMember
from family_api.errors import DomainError, NotFoundError
from family_api.ids import new_id
from family_api.services.exercise_catalog import load_catalog
from family_api.services.gym import UnknownExerciseError

# Beyond this many reps the estimate says little about one.
MAX_REPS_FOR_1RM = 12

_SESSION_FIELDS = ("routine_id", "name", "started_at", "finished_at", "notes")
_LINE_FIELDS = (
    "exercise_key", "custom_exercise_id", "rir_min", "rir_max", "rest_seconds", "note",
    "skipped",
)
_SET_FIELDS = (
    "kind", "weight_g", "reps", "seconds", "rir", "target_min", "target_max", "to_failure", "done",
)


class SessionChangedError(DomainError):
    type_slug = "session_changed"
    status = 409
    title = "Este entrenamiento cambió en otra pantalla"


class SessionInProgressError(DomainError):
    type_slug = "session_in_progress"
    status = 409
    title = "Ya tienes un entrenamiento sin terminar"


class Exercise(NamedTuple):
    """Which one it is: exactly one of the two."""

    key: str | None
    custom_id: UUID | None


class Place(NamedTuple):
    """Where a session goes in the history. It outlives its row."""

    started_at: datetime
    session_id: UUID


@dataclass
class LastTime:
    performed_on: date
    sets: list[GymSet] = field(default_factory=list)


@dataclass(frozen=True)
class Record:
    line: GymSessionExercise
    best: GymSet


@dataclass(frozen=True)
class SessionSummary:
    id: UUID
    routine_id: UUID | None
    name: str
    performed_on: date
    started_at: datetime
    finished_at: datetime
    exercise_count: int
    done_sets: int


def encode_cursor(place: Place) -> str:
    return encode_place(*place)


def decode_cursor(cursor: str) -> Place:
    return Place(*decode_place(cursor, datetime.fromisoformat))


def exercise_of(line: GymRoutineExercise | GymSessionExercise) -> Exercise:
    return Exercise(line.exercise_key, line.custom_exercise_id)


def _whole(member: HouseholdMember) -> Any:
    return (
        select(GymSession)
        .where(GymSession.member_id == member.id)
        .options(
            selectinload(GymSession.exercises).selectinload(GymSessionExercise.custom_exercise),
            selectinload(GymSession.exercises).selectinload(GymSessionExercise.sets),
        )
        .execution_options(populate_existing=True)
    )


async def get_session(
    session: AsyncSession, member: HouseholdMember, session_id: UUID
) -> GymSession:
    found: GymSession | None = await session.scalar(
        _whole(member).where(GymSession.id == session_id)
    )
    if found is None:
        raise NotFoundError
    return found


async def active_session(session: AsyncSession, member: HouseholdMember) -> GymSession | None:
    found: GymSession | None = await session.scalar(
        _whole(member).where(GymSession.finished_at.is_(None))
    )
    return found


async def list_sessions(
    session: AsyncSession, member: HouseholdMember, limit: int, after: Place | None = None
) -> list[SessionSummary]:
    """The finished ones, newest first."""
    exercises = (
        select(func.count())
        .where(GymSessionExercise.session_id == GymSession.id)
        .scalar_subquery()
    )
    done = (
        select(func.count())
        .select_from(GymSet)
        .join(GymSessionExercise, GymSessionExercise.id == GymSet.session_exercise_id)
        .where(GymSessionExercise.session_id == GymSession.id, GymSet.done)
        .scalar_subquery()
    )
    place = tuple_(GymSession.started_at, GymSession.id)
    stmt = select(
        GymSession.id, GymSession.routine_id, GymSession.name, GymSession.performed_on,
        GymSession.started_at, GymSession.finished_at, exercises, done,
    ).where(GymSession.member_id == member.id, GymSession.finished_at.is_not(None))
    if after is not None:
        stmt = stmt.where(place < tuple_(literal(after.started_at), literal(after.session_id)))
    rows = await session.execute(
        stmt.order_by(GymSession.started_at.desc(), GymSession.id.desc()).limit(limit)
    )
    return [
        SessionSummary(id, routine_id, name, day, started_at, finished_at, exercise_count, sets)
        for id, routine_id, name, day, started_at, finished_at, exercise_count, sets in rows
        if finished_at is not None
    ]


def _content(found: GymSession) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """In the shape in which `save_session` receives it."""
    return (
        {name: getattr(found, name) for name in _SESSION_FIELDS},
        [
            {
                **{name: getattr(line, name) for name in _LINE_FIELDS},
                "sets": [{name: getattr(one, name) for name in _SET_FIELDS} for one in line.sets],
            }
            for line in found.exercises
        ],
    )


async def _check_references(
    session: AsyncSession,
    member: HouseholdMember,
    routine_id: UUID | None,
    lines: Sequence[dict[str, Any]],
) -> None:
    """Archived is fine: it may have been trained before, without a connection."""
    if routine_id is not None:
        mine = await session.scalar(
            select(GymRoutine.id).where(
                GymRoutine.id == routine_id, GymRoutine.member_id == member.id
            )
        )
        if mine is None:
            raise NotFoundError

    keys = {line["exercise_key"] for line in lines} - {None} - load_catalog().keys()
    for table in (GymRoutineExercise, GymSessionExercise):
        if keys:
            # Dropped from the catalog after it was planned or trained.
            keys -= set(
                await session.scalars(
                    select(table.exercise_key).where(
                        table.member_id == member.id, table.exercise_key.in_(keys)
                    )
                )
            )
    own = {line["custom_exercise_id"] for line in lines} - {None}
    if own:
        own -= set(
            await session.scalars(
                select(GymCustomExercise.id).where(
                    GymCustomExercise.member_id == member.id, GymCustomExercise.id.in_(own)
                )
            )
        )
    if keys or own:
        raise UnknownExerciseError


async def _day_in_household(
    session: AsyncSession, member: HouseholdMember, moment: datetime
) -> date:
    timezone = await session.scalar(
        select(Household.timezone).where(Household.id == member.household_id)
    )
    assert timezone is not None
    return moment.astimezone(ZoneInfo(timezone)).date()


async def save_session(
    session: AsyncSession,
    member: HouseholdMember,
    session_id: UUID,
    revision: int,
    fields: dict[str, Any],
    lines: Sequence[dict[str, Any]],
) -> GymSession:
    """Create or replace it whole, if nobody else changed it since `revision`.

    Content that is already there is not a change, whatever the revision: the
    answer to the first time may have been lost on the way.
    """
    # One save at a time per member, so what is checked is still true when written.
    await session.execute(
        select(HouseholdMember.id)
        .where(HouseholdMember.id == member.id)
        .with_for_update(key_share=True)
    )
    owner = await session.scalar(select(GymSession.member_id).where(GymSession.id == session_id))
    if owner is None and revision > 0:
        # It was deleted from another screen, and stays deleted.
        raise NotFoundError
    current = None if owner is None else await get_session(session, member, session_id)
    if current is not None:
        if _content(current) == (fields, list(lines)):
            return current
        if current.revision != revision:
            raise SessionChangedError

    await _check_references(session, member, fields["routine_id"], lines)
    if fields["finished_at"] is None:
        unfinished = await session.scalar(
            select(GymSession.id).where(
                GymSession.member_id == member.id,
                GymSession.finished_at.is_(None),
                GymSession.id != session_id,
            )
        )
        if unfinished is not None:
            raise SessionInProgressError

    started_at = fields["started_at"]
    if current is not None and current.started_at == started_at:
        performed_on = current.performed_on
    else:
        performed_on = await _day_in_household(session, member, started_at)
    values = {**fields, "performed_on": performed_on, "revision": revision + 1}
    owned = {"household_id": member.household_id, "member_id": member.id}
    await session.execute(
        insert(GymSession)
        .values(id=session_id, **owned, **values)
        .on_conflict_do_update(
            index_elements=[GymSession.id], set_={**values, "updated_at": func.now()}
        )
    )
    await session.execute(
        delete(GymSessionExercise).where(GymSessionExercise.session_id == session_id)
    )
    line_rows: list[dict[str, Any]] = []
    set_rows: list[dict[str, Any]] = []
    for position, line in enumerate(lines):
        line_id = new_id()
        line_rows.append({
            "id": line_id, "session_id": session_id, "position": position, **owned,
            **{name: line[name] for name in _LINE_FIELDS},
        })
        set_rows += [
            {"id": new_id(), "session_exercise_id": line_id, "position": i, **owned, **one}
            for i, one in enumerate(line["sets"])
        ]
    if line_rows:
        await session.execute(insert(GymSessionExercise), line_rows)
    if set_rows:
        await session.execute(insert(GymSet), set_rows)
    return await get_session(session, member, session_id)


async def delete_session(
    session: AsyncSession, member: HouseholdMember, session_id: UUID
) -> None:
    deleted = await session.scalar(
        delete(GymSession)
        .where(GymSession.id == session_id, GymSession.member_id == member.id)
        .returning(GymSession.id)
    )
    if deleted is None:
        raise NotFoundError


def _done_before(
    member: HouseholdMember, exercises: set[Exercise], before: GymSession | None
) -> list[Any]:
    """The sets of these exercises done in finished sessions, before one or ever."""
    conditions = [
        GymSession.member_id == member.id,
        GymSession.finished_at.is_not(None),
        GymSet.done,
        GymSessionExercise.exercise_key.in_([e.key for e in exercises if e.key])
        | GymSessionExercise.custom_exercise_id.in_(
            [e.custom_id for e in exercises if e.custom_id]
        ),
    ]
    if before is not None:
        conditions.append(
            tuple_(GymSession.started_at, GymSession.id)
            < tuple_(literal(before.started_at), literal(before.id))
        )
    return conditions


async def last_times(
    session: AsyncSession,
    member: HouseholdMember,
    lines: Iterable[GymRoutineExercise | GymSessionExercise],
    before: GymSession | None = None,
) -> dict[Exercise, LastTime]:
    exercises = {exercise_of(line) for line in lines}
    if not exercises:
        return {}
    which = (GymSessionExercise.exercise_key, GymSessionExercise.custom_exercise_id)
    turn = func.row_number().over(
        partition_by=which, order_by=(GymSession.started_at.desc(), GymSession.id.desc())
    )
    ranked = (
        select(*which, GymSession.id.label("id"), GymSession.performed_on, turn.label("turn"))
        .select_from(GymSession)
        .join(GymSessionExercise, GymSessionExercise.session_id == GymSession.id)
        .join(GymSet, GymSet.session_exercise_id == GymSessionExercise.id)
        .where(*_done_before(member, exercises, before))
        .subquery()
    ).c
    latest = (
        await session.execute(
            select(ranked.exercise_key, ranked.custom_exercise_id, ranked.id, ranked.performed_on)
            .where(ranked.turn == 1)
        )
    ).all()
    session_ids = {Exercise(key, custom): id for key, custom, id, _ in latest}
    times = {Exercise(key, custom): LastTime(day) for key, custom, _, day in latest}
    rows = await session.execute(
        select(*which, GymSessionExercise.session_id, GymSet)
        .select_from(GymSessionExercise)
        .join(GymSet, GymSet.session_exercise_id == GymSessionExercise.id)
        .where(GymSessionExercise.session_id.in_(set(session_ids.values())), GymSet.done)
        .order_by(GymSessionExercise.position, GymSet.position)
    )
    for key, custom, session_id, one in rows:
        exercise = Exercise(key, custom)
        if session_ids.get(exercise) == session_id:
            times[exercise].sets.append(one)
    return times


class _Lift(NamedTuple):
    """`amount` is reps or seconds; `timed` tells which. No weight is 0."""

    timed: bool
    amount: int
    weight_g: int


def _lift(weight_g: int | None, reps: int | None, seconds: int | None) -> _Lift | None:
    amount = seconds if reps is None else reps
    return _Lift(reps is None, amount, weight_g or 0) if amount else None


def _is_record(lift: _Lift, earlier: Iterable[_Lift]) -> bool:
    """More weight for as many reps, or more reps when there is no weight.

    It has to beat something, and nothing earlier may already equal it.
    """
    same = [e for e in earlier if e.timed == lift.timed]
    if not lift.weight_g:
        bare = [e.amount for e in same if not e.weight_g]
        return bool(bare) and lift.amount > max(bare)
    beats = any(e.weight_g and e.weight_g < lift.weight_g and e.amount <= lift.amount for e in same)
    equaled = any(e.weight_g >= lift.weight_g and e.amount >= lift.amount for e in same)
    return beats and not equaled


async def records(
    session: AsyncSession, member: HouseholdMember, trained: GymSession
) -> list[Record]:
    """The best record of each exercise in it. An unfinished session has none yet."""
    if trained.finished_at is None or not trained.exercises:
        return []
    exercises = {exercise_of(line) for line in trained.exercises}
    rows = await session.execute(
        select(
            GymSessionExercise.exercise_key, GymSessionExercise.custom_exercise_id,
            GymSet.weight_g, GymSet.reps, GymSet.seconds,
        )
        .select_from(GymSession)
        .join(GymSessionExercise, GymSessionExercise.session_id == GymSession.id)
        .join(GymSet, GymSet.session_exercise_id == GymSessionExercise.id)
        .where(*_done_before(member, exercises, trained), GymSet.kind == "working")
        .distinct()
    )
    earlier: dict[Exercise, list[_Lift]] = defaultdict(list)
    for key, custom, *measures in rows:
        if (lift := _lift(*measures)) is not None:
            earlier[Exercise(key, custom)].append(lift)

    best: dict[Exercise, tuple[tuple[int, int], Record]] = {}
    for line in trained.exercises:
        exercise = exercise_of(line)
        for one in line.sets:
            lift = _lift(one.weight_g, one.reps, one.seconds)
            if not one.done or one.kind != "working" or lift is None:
                continue
            rank = (lift.weight_g, lift.amount)
            beaten = exercise not in best or rank > best[exercise][0]
            if beaten and _is_record(lift, earlier[exercise]):
                best[exercise] = (rank, Record(line, one))
    return [record for _, record in best.values()]


def estimated_1rm_g(sets: Iterable[GymSet]) -> int | None:
    """Epley, in whole grams, from the working sets that were done."""
    estimates = [
        one.weight_g if one.reps == 1 else one.weight_g * (30 + one.reps) // 30
        for one in sets
        if one.done and one.kind == "working" and one.weight_g
        and one.reps and one.reps <= MAX_REPS_FOR_1RM
    ]
    return max(estimates, default=None)
