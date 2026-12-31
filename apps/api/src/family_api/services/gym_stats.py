"""What a member's finished sessions add up to. Everything is the caller's own.

Only reads and groups: the figures come from `gym_progress`.
"""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from itertools import groupby
from typing import Literal
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.gym import GymCustomExercise, GymSession, GymSessionExercise, GymSet
from family_api.db.models.household import Household, HouseholdMember
from family_api.errors import NotFoundError
from family_api.periods import today_in
from family_api.services.exercise_catalog import load_catalog
from family_api.services.gym_progress import (
    Best,
    Bests,
    Lift,
    best_estimated_1rm_g,
    best_lift,
    bests,
    counted_lift,
    in_order,
    is_effective,
    last_weeks,
    muscle_sets,
    new_records,
    week_of,
)
from family_api.services.gym_sessions import Exercise

# What fits in a glance; the page of each exercise has the rest.
MAX_RECENT_RECORDS = 20


@dataclass(frozen=True)
class ExerciseCard:
    """An exercise as it is shown on its own page, archived or not."""

    exercise_key: str | None
    custom_exercise_id: UUID | None
    name: str
    measure: str
    equipment: str
    primary_muscles: tuple[str, ...]
    secondary_muscles: tuple[str, ...]
    drawing: str | None = None
    poses: int = 0
    instructions: tuple[str, ...] = ()
    tips: tuple[str, ...] = ()


@dataclass(frozen=True)
class Week:
    starts_on: date
    sessions: int
    muscles: list[tuple[str, float]]


@dataclass(frozen=True)
class SessionRecords:
    session_id: UUID
    performed_on: date
    card: ExerciseCard
    bests: list[Best]


@dataclass(frozen=True)
class Trained:
    """One exercise in one session."""

    session_id: UUID
    performed_on: date
    exercise: Exercise
    lifts: list[Lift]


@dataclass(frozen=True)
class SessionProgress:
    session_id: UUID
    performed_on: date
    best: Lift
    estimated_1rm_g: int | None
    lifts: list[Lift]


@dataclass(frozen=True)
class ExerciseProgress:
    measured_by: Literal["weight", "reps", "seconds"]
    sessions: list[SessionProgress]
    records: list[tuple[Best, date]]


def _own_card(own: GymCustomExercise) -> ExerciseCard:
    return ExerciseCard(
        exercise_key=None, custom_exercise_id=own.id, name=own.name, measure=own.measure,
        equipment=own.equipment, primary_muscles=(own.primary_muscle,),
        secondary_muscles=tuple(own.secondary_muscles),
    )


def _catalog_card(key: str) -> ExerciseCard | None:
    known = load_catalog().get(key)
    if known is None:
        return None
    return ExerciseCard(
        exercise_key=key, custom_exercise_id=None, name=known.name, measure=known.measure,
        equipment=known.equipment, primary_muscles=known.primary_muscles,
        secondary_muscles=known.secondary_muscles, drawing=known.drawing, poses=known.poses,
        instructions=known.instructions, tips=known.tips,
    )


async def exercise_card(
    session: AsyncSession, member: HouseholdMember, ref: str
) -> ExerciseCard:
    """By its catalog key, or by the id of one of the member's own."""
    if (known := _catalog_card(ref)) is not None:
        return known
    try:
        own_id = UUID(ref)
    except ValueError:
        raise NotFoundError from None
    own = await session.scalar(
        select(GymCustomExercise).where(
            GymCustomExercise.id == own_id, GymCustomExercise.member_id == member.id
        )
    )
    if own is None:
        raise NotFoundError
    return _own_card(own)


async def _trained(
    session: AsyncSession, member: HouseholdMember, exercises: set[Exercise]
) -> list[Trained]:
    """Every time these were trained, oldest first, with the sets that count."""
    rows = await session.execute(
        select(
            GymSession.id, GymSession.performed_on,
            GymSessionExercise.exercise_key, GymSessionExercise.custom_exercise_id,
            GymSet.kind, GymSet.done, GymSet.weight_g, GymSet.reps, GymSet.seconds,
        )
        .select_from(GymSession)
        .join(GymSessionExercise, GymSessionExercise.session_id == GymSession.id)
        .join(GymSet, GymSet.session_exercise_id == GymSessionExercise.id)
        .where(
            GymSession.member_id == member.id,
            GymSession.finished_at.is_not(None),
            GymSessionExercise.exercise_key.in_([e.key for e in exercises if e.key])
            | GymSessionExercise.custom_exercise_id.in_(
                [e.custom_id for e in exercises if e.custom_id]
            ),
        )
        .order_by(
            GymSession.started_at, GymSession.id, GymSessionExercise.position, GymSet.position
        )
    )
    # An exercise may be twice in a session: it is still one time.
    found: dict[tuple[UUID, Exercise], Trained] = {}
    for session_id, day, key, custom_id, kind, done, weight_g, reps, seconds in rows:
        if (lift := counted_lift(kind, done, weight_g, reps, seconds)) is None:
            continue
        exercise = Exercise(key, custom_id)
        time = found.setdefault(
            (session_id, exercise), Trained(session_id, day, exercise, [])
        )
        time.lifts.append(lift)
    return list(found.values())


async def overview(
    session: AsyncSession, member: HouseholdMember, weeks: int
) -> tuple[list[Week], list[SessionRecords]]:
    """The last weeks, this one included, and the records broken in them."""
    timezone = await session.scalar(
        select(Household.timezone).where(Household.id == member.household_id)
    )
    assert timezone is not None
    mondays = last_weeks(today_in(timezone), weeks)
    in_these_weeks = (
        GymSession.member_id == member.id,
        GymSession.finished_at.is_not(None),
        GymSession.performed_on >= mondays[0],
        GymSession.performed_on < mondays[-1] + timedelta(weeks=1),
    )
    days = await session.scalars(select(GymSession.performed_on).where(*in_these_weeks))
    count: dict[date, int] = defaultdict(int)
    for day in days:
        count[week_of(day)] += 1

    grouped = (
        GymSession.performed_on, GymSessionExercise.exercise_key,
        GymSessionExercise.custom_exercise_id, GymSet.kind, GymSet.done,
    )
    rows = await session.execute(
        select(*grouped, func.count())
        .select_from(GymSession)
        .join(GymSessionExercise, GymSessionExercise.session_id == GymSession.id)
        .join(GymSet, GymSet.session_exercise_id == GymSessionExercise.id)
        .where(*in_these_weeks)
        .group_by(*grouped)
    )
    sets: list[tuple[date, Exercise, int]] = [
        (day, Exercise(key, custom_id), amount)
        for day, key, custom_id, kind, done, amount in rows
        if is_effective(kind, done)
    ]
    exercises = {exercise for _, exercise, _ in sets}
    own = await session.scalars(
        select(GymCustomExercise).where(
            GymCustomExercise.member_id == member.id,
            GymCustomExercise.id.in_([e.custom_id for e in exercises if e.custom_id]),
        )
    )
    cards = {Exercise(None, one.id): _own_card(one) for one in own}
    for exercise in exercises:
        if exercise.key is not None:
            # One dropped from the catalog keeps its records, but trains nothing known.
            cards[exercise] = _catalog_card(exercise.key) or ExerciseCard(
                exercise.key, None, exercise.key, "reps", "other", (), ()
            )

    by_week: dict[date, list[tuple[int, tuple[str, ...], tuple[str, ...]]]] = defaultdict(list)
    for day, exercise, amount in sets:
        card = cards[exercise]
        by_week[week_of(day)].append((amount, card.primary_muscles, card.secondary_muscles))
    return (
        [Week(monday, count[monday], muscle_sets(by_week[monday])) for monday in mondays],
        _recent_records(await _trained(session, member, exercises), cards, mondays[0]),
    )


def _recent_records(
    trained: list[Trained], cards: dict[Exercise, ExerciseCard], since: date
) -> list[SessionRecords]:
    held: dict[Exercise, Bests] = {}
    by_session: list[list[SessionRecords]] = []
    for _, times in groupby(trained, key=lambda time: time.session_id):
        broken = []
        for time in times:
            earlier = held.get(time.exercise, {})
            records = new_records(earlier, time.lifts)
            held[time.exercise] = bests(time.lifts, earlier)
            if records and time.performed_on >= since:
                broken.append(SessionRecords(
                    time.session_id, time.performed_on, cards[time.exercise], records
                ))
        by_session.append(broken)
    newest = [one for broken in reversed(by_session) for one in broken]
    return newest[:MAX_RECENT_RECORDS]


async def exercise_progress(
    session: AsyncSession, member: HouseholdMember, card: ExerciseCard
) -> ExerciseProgress:
    exercise = Exercise(card.exercise_key, card.custom_exercise_id)
    trained = await _trained(session, member, {exercise})
    timed = card.measure == "time"
    sessions = [
        SessionProgress(
            time.session_id, time.performed_on, best, best_estimated_1rm_g(time.lifts), time.lifts
        )
        for time in trained
        if (best := best_lift(time.lifts, timed=timed)) is not None
    ]
    held: Bests = {}
    since: dict[Best, date] = {}
    for time in trained:
        held = bests(time.lifts, held)
        for record in held.values():
            since.setdefault(record, time.performed_on)
    weighted = any(one.best.weight_g for one in sessions)
    return ExerciseProgress(
        measured_by="seconds" if timed else "weight" if weighted else "reps",
        sessions=sessions,
        records=[(record, since[record]) for record in in_order(held)],
    )
