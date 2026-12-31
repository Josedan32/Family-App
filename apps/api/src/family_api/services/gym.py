"""Routines, own exercises and the weight unit. Everything is the caller's own.

Weights are integer grams. Rounding to pounds or kilos happens when they are
shown, never here.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from family_api.db.models.gym import (
    GymCustomExercise,
    GymRoutine,
    GymRoutineExercise,
    GymRoutineSet,
    GymSessionExercise,
    GymSettings,
)
from family_api.db.models.household import HouseholdMember
from family_api.errors import DomainError, NotFoundError
from family_api.ids import new_id
from family_api.services.exercise_catalog import load_catalog
from family_api.services.gym_plan import as_rows, resolve_sets, summary

DEFAULT_WEIGHT_UNIT = "lb"


class UnknownExerciseError(DomainError):
    """Uniform for a key that does not exist and an exercise of someone else."""

    type_slug = "unknown_exercise"
    status = 422
    title = "Uno de los ejercicios no existe"


class WeekdayTakenError(DomainError):
    type_slug = "weekday_taken"
    status = 409
    title = "Ese día ya tiene una rutina"


@dataclass(frozen=True)
class ExerciseLabel:
    """What a routine or a session shows of an exercise that may no longer be on any list."""

    name: str
    measure: str
    equipment: str


async def weight_unit(session: AsyncSession, member: HouseholdMember) -> str:
    unit = await session.scalar(
        select(GymSettings.weight_unit).where(GymSettings.member_id == member.id)
    )
    return unit or DEFAULT_WEIGHT_UNIT


async def set_weight_unit(session: AsyncSession, member: HouseholdMember, unit: str) -> None:
    await session.execute(
        insert(GymSettings)
        .values(
            id=new_id(), household_id=member.household_id, member_id=member.id,
            weight_unit=unit,
        )
        .on_conflict_do_update(
            constraint="uq_gym_settings_member",
            set_={"weight_unit": unit, "updated_at": func.now()},
        )
    )


async def list_custom_exercises(
    session: AsyncSession, member: HouseholdMember
) -> list[GymCustomExercise]:
    return list(
        await session.scalars(
            select(GymCustomExercise)
            .where(
                GymCustomExercise.member_id == member.id,
                GymCustomExercise.archived_at.is_(None),
            )
            .order_by(func.lower(GymCustomExercise.name), GymCustomExercise.id)
        )
    )


async def create_custom_exercise(
    session: AsyncSession, member: HouseholdMember, fields: dict[str, Any]
) -> GymCustomExercise:
    exercise = GymCustomExercise(
        id=new_id(), household_id=member.household_id, member_id=member.id, **fields
    )
    session.add(exercise)
    await session.flush()
    return exercise


async def _own_exercise(
    session: AsyncSession, member: HouseholdMember, exercise_id: UUID
) -> GymCustomExercise:
    exercise = await session.scalar(
        select(GymCustomExercise).where(
            GymCustomExercise.id == exercise_id, GymCustomExercise.member_id == member.id
        )
    )
    if exercise is None:
        raise NotFoundError
    return exercise


async def update_custom_exercise(
    session: AsyncSession, member: HouseholdMember, exercise_id: UUID, changes: dict[str, Any]
) -> GymCustomExercise:
    exercise = await _own_exercise(session, member, exercise_id)
    if exercise.archived_at is not None:
        raise NotFoundError
    for field, value in changes.items():
        setattr(exercise, field, value)
    await session.flush()
    return exercise


async def archive_custom_exercise(
    session: AsyncSession, member: HouseholdMember, exercise_id: UUID
) -> None:
    exercise = await _own_exercise(session, member, exercise_id)
    exercise.archived_at = exercise.archived_at or func.now()
    await session.flush()


def _active_routines(member: HouseholdMember) -> Any:
    return (
        select(GymRoutine)
        .where(GymRoutine.member_id == member.id, GymRoutine.archived_at.is_(None))
        .options(
            selectinload(GymRoutine.exercises).selectinload(GymRoutineExercise.custom_exercise),
            selectinload(GymRoutine.exercises).selectinload(GymRoutineExercise.planned_sets),
        )
        .execution_options(populate_existing=True)
    )


async def list_routines(session: AsyncSession, member: HouseholdMember) -> list[GymRoutine]:
    """Monday first; the ones without a day at the end."""
    return list(
        await session.scalars(
            _active_routines(member).order_by(
                GymRoutine.weekday.nulls_last(), GymRoutine.created_at, GymRoutine.id
            )
        )
    )


async def get_routine(
    session: AsyncSession, member: HouseholdMember, routine_id: UUID
) -> GymRoutine:
    routine: GymRoutine | None = await session.scalar(
        _active_routines(member).where(GymRoutine.id == routine_id)
    )
    if routine is None:
        raise NotFoundError
    return routine


def label(line: GymRoutineExercise | GymSessionExercise) -> ExerciseLabel:
    if line.custom_exercise is not None:
        own = line.custom_exercise
        return ExerciseLabel(own.name, own.measure, own.equipment)
    key = line.exercise_key or ""
    known = load_catalog().get(key)
    if known is None:
        return ExerciseLabel(key, "reps", "other")
    return ExerciseLabel(known.name, known.measure, known.equipment)


async def _check_exercises(
    session: AsyncSession,
    member: HouseholdMember,
    routine_id: UUID,
    lines: Sequence[dict[str, Any]],
) -> None:
    """Known and the member's own, or already in this routine: archiving an
    exercise, or dropping it from the catalog, must not block editing it."""
    used = (
        await session.execute(
            select(GymRoutineExercise.exercise_key, GymRoutineExercise.custom_exercise_id)
            .where(
                GymRoutineExercise.routine_id == routine_id,
                GymRoutineExercise.member_id == member.id,
            )
        )
    ).all()
    active = {exercise.id for exercise in await list_custom_exercises(session, member)}
    keys = load_catalog().keys() | {key for key, _ in used}
    own = active | {custom_id for _, custom_id in used}
    for line in lines:
        custom_id = line["custom_exercise_id"]
        known = line["exercise_key"] in keys if custom_id is None else custom_id in own
        if not known:
            raise UnknownExerciseError


async def save_routine(
    session: AsyncSession,
    member: HouseholdMember,
    routine_id: UUID,
    fields: dict[str, Any],
    lines: Sequence[dict[str, Any]],
) -> GymRoutine:
    """Create or replace it whole. The id comes from the client, so a request
    sent twice still leaves one routine."""
    owner = {"household_id": member.household_id, "member_id": member.id}
    upsert = (
        insert(GymRoutine)
        .values(id=routine_id, **owner, **fields)
        .on_conflict_do_update(
            index_elements=[GymRoutine.id],
            set_={**fields, "updated_at": func.now()},
            where=(GymRoutine.member_id == member.id) & GymRoutine.archived_at.is_(None),
        )
        .returning(GymRoutine.id)
    )
    # All or nothing: whatever fails here takes the routine back with it.
    async with session.begin_nested():
        try:
            saved = await session.scalar(upsert)
        except IntegrityError as exc:
            if "uq_gym_routine_active_weekday" not in str(exc.orig):
                raise
            raise WeekdayTakenError from exc
        if saved is None:
            raise NotFoundError
        await _check_exercises(session, member, routine_id, lines)
        stored = await session.scalars(
            select(GymRoutineExercise)
            .where(GymRoutineExercise.routine_id == routine_id)
            .options(selectinload(GymRoutineExercise.planned_sets))
            .order_by(GymRoutineExercise.position)
            .execution_options(populate_existing=True)
        )
        plans = resolve_sets(lines, stored.all())
        line_rows: list[dict[str, Any]] = []
        set_rows: list[dict[str, Any]] = []
        for position, (line, sets) in enumerate(zip(lines, plans, strict=True)):
            line_id = new_id()
            shared = {name: value for name, value in line.items() if name != "planned_sets"}
            line_rows.append({
                "id": line_id, "routine_id": routine_id, "position": position, **owner,
                **shared, **summary(sets),
            })
            set_rows += [
                {"id": new_id(), "routine_exercise_id": line_id, "position": i, **owner, **one}
                for i, one in enumerate(as_rows(sets))
            ]
        await session.execute(
            delete(GymRoutineExercise).where(GymRoutineExercise.routine_id == routine_id)
        )
        if line_rows:
            await session.execute(insert(GymRoutineExercise), line_rows)
            await session.execute(insert(GymRoutineSet), set_rows)
    return await get_routine(session, member, routine_id)


async def archive_routine(
    session: AsyncSession, member: HouseholdMember, routine_id: UUID
) -> None:
    archived = await session.scalar(
        update(GymRoutine)
        .where(GymRoutine.id == routine_id, GymRoutine.member_id == member.id)
        .values(archived_at=func.coalesce(GymRoutine.archived_at, func.now()))
        .returning(GymRoutine.id)
    )
    if archived is None:
        raise NotFoundError
