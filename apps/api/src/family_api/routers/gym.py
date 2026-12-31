"""Gym, inside the personal hub: only the caller's own data.

Every route here must declare `HubMember` (docs/visibility-rules.md §5.5).
"""

from dataclasses import asdict
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.cursors import MalformedCursorError
from family_api.db.models.gym import GymRoutine, GymRoutineExercise, GymSession
from family_api.db.models.household import HouseholdMember
from family_api.db.session import get_session
from family_api.errors import NotFoundError
from family_api.schemas.gym import (
    BestResponse,
    CatalogExerciseResponse,
    CreateCustomExerciseRequest,
    CustomExerciseResponse,
    ExerciseCardResponse,
    ExerciseGuideResponse,
    ExerciseProgressResponse,
    ExercisesResponse,
    GymSettingsBody,
    HeldRecordResponse,
    LastTimeResponse,
    LiftResponse,
    ProgressResponse,
    RecentRecordResponse,
    RecordResponse,
    RoutineExerciseBody,
    RoutineExerciseResponse,
    RoutineResponse,
    SaveRoutineRequest,
    SaveSessionRequest,
    SessionExerciseBody,
    SessionExerciseResponse,
    SessionListResponse,
    SessionProgressResponse,
    SessionResponse,
    SessionSummaryResponse,
    UpdateCustomExerciseRequest,
    WeekResponse,
)
from family_api.security.hub import HubMember
from family_api.services import gym as gym_service
from family_api.services import gym_sessions as session_service
from family_api.services import gym_stats as stats_service
from family_api.services.exercise_catalog import load_catalog
from family_api.services.gym_plan import as_rows, planned_sets, summary
from family_api.services.gym_progress import Best, Lift, best_estimated_1rm_g
from family_api.services.gym_sessions import Exercise, LastTime, Place, exercise_of

router = APIRouter(prefix="/me/hub/gym", tags=["gym"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _last_time(times: dict[Exercise, LastTime], exercise: Exercise) -> LastTimeResponse | None:
    last = times.get(exercise)
    return None if last is None else LastTimeResponse.model_validate(last)


def _routine_line(
    line: GymRoutineExercise, times: dict[Exercise, LastTime]
) -> RoutineExerciseResponse:
    sets = planned_sets(line)
    return RoutineExerciseResponse.model_validate({
        **{field: getattr(line, field) for field in RoutineExerciseBody.model_fields},
        **asdict(gym_service.label(line)),
        **summary(sets),
        "planned_sets": as_rows(sets),
        "last_time": _last_time(times, exercise_of(line)),
    })


def _routine(routine: GymRoutine, times: dict[Exercise, LastTime]) -> RoutineResponse:
    return RoutineResponse(
        id=routine.id, name=routine.name, weekday=routine.weekday, notes=routine.notes,
        exercises=[_routine_line(line, times) for line in routine.exercises],
    )


def _lift(lift: Lift) -> dict[str, int | None]:
    return {**lift._asdict(), "weight_g": lift.weight_g or None}


def _best(best: Best) -> BestResponse:
    estimate = best.value if best.kind == "one_rep_max" else None
    return BestResponse(kind=best.kind, estimated_1rm_g=estimate, **_lift(best.lift))


async def _session(
    session: AsyncSession, member: HouseholdMember, trained: GymSession
) -> SessionResponse:
    times = await session_service.last_times(session, member, trained.exercises, before=trained)
    records = await session_service.records(session, member, trained)
    return SessionResponse(
        id=trained.id, revision=trained.revision, routine_id=trained.routine_id,
        name=trained.name, performed_on=trained.performed_on, started_at=trained.started_at,
        finished_at=trained.finished_at, notes=trained.notes,
        exercises=[
            SessionExerciseResponse.model_validate(
                {
                    **{field: getattr(line, field) for field in SessionExerciseBody.model_fields},
                    **asdict(gym_service.label(line)),
                    "last_time": _last_time(times, exercise_of(line)),
                    "estimated_1rm_g": best_estimated_1rm_g(
                        session_service.counted_lifts(line.sets)
                    ),
                },
                from_attributes=True,
            )
            for line in trained.exercises
        ],
        records=[
            RecordResponse(
                exercise_key=record.line.exercise_key,
                custom_exercise_id=record.line.custom_exercise_id,
                name=gym_service.label(record.line).name,
                bests=[_best(best) for best in record.bests],
                **_lift(record.bests[0].lift),
            )
            for record in records
        ],
    )


@router.get("/exercises")
async def list_exercises(member: HubMember, session: SessionDep) -> ExercisesResponse:
    custom = await gym_service.list_custom_exercises(session, member)
    return ExercisesResponse(
        catalog=[CatalogExerciseResponse.model_validate(e) for e in load_catalog().values()],
        custom=[CustomExerciseResponse.model_validate(e) for e in custom],
    )


@router.get("/exercises/{exercise_key}/guide")
async def read_exercise_guide(exercise_key: str, member: HubMember) -> ExerciseGuideResponse:
    exercise = load_catalog().get(exercise_key)
    if exercise is None or not exercise.instructions:
        raise NotFoundError
    return ExerciseGuideResponse.model_validate(exercise)


@router.get("/exercises/{ref}")
async def read_exercise(
    ref: str, member: HubMember, session: SessionDep
) -> ExerciseCardResponse:
    card = await stats_service.exercise_card(session, member, ref)
    return ExerciseCardResponse.model_validate(card)


@router.get("/exercises/{ref}/progress")
async def read_exercise_progress(
    ref: str, member: HubMember, session: SessionDep
) -> ExerciseProgressResponse:
    card = await stats_service.exercise_card(session, member, ref)
    progress = await stats_service.exercise_progress(session, member, card)
    return ExerciseProgressResponse(
        measured_by=progress.measured_by,
        sessions=[
            SessionProgressResponse(
                session_id=one.session_id, performed_on=one.performed_on,
                best=LiftResponse(**_lift(one.best)), estimated_1rm_g=one.estimated_1rm_g,
                sets=[LiftResponse(**_lift(lift)) for lift in one.lifts],
            )
            for one in progress.sessions
        ],
        records=[
            HeldRecordResponse(performed_on=day, **_best(best).model_dump())
            for best, day in progress.records
        ],
    )


@router.get("/progress")
async def read_progress(
    member: HubMember,
    session: SessionDep,
    weeks: Annotated[int, Query(ge=1, le=52)] = 12,
) -> ProgressResponse:
    last, records = await stats_service.overview(session, member, weeks)
    return ProgressResponse(
        weeks=[
            WeekResponse.model_validate({
                "starts_on": week.starts_on, "sessions": week.sessions,
                "muscles": [{"muscle": muscle, "sets": sets} for muscle, sets in week.muscles],
            })
            for week in last
        ],
        records=[
            RecentRecordResponse(
                session_id=one.session_id, performed_on=one.performed_on,
                exercise_key=one.card.exercise_key,
                custom_exercise_id=one.card.custom_exercise_id, name=one.card.name,
                bests=[_best(best) for best in one.bests],
                **_lift(one.bests[0].lift),
            )
            for one in records
        ],
    )


@router.post("/exercises", status_code=status.HTTP_201_CREATED)
async def create_exercise(
    body: CreateCustomExerciseRequest, member: HubMember, session: SessionDep
) -> CustomExerciseResponse:
    exercise = await gym_service.create_custom_exercise(session, member, body.model_dump())
    await session.commit()
    return CustomExerciseResponse.model_validate(exercise)


@router.patch("/exercises/{exercise_id}")
async def update_exercise(
    exercise_id: UUID, body: UpdateCustomExerciseRequest, member: HubMember, session: SessionDep
) -> CustomExerciseResponse:
    exercise = await gym_service.update_custom_exercise(
        session, member, exercise_id, body.model_dump(exclude_unset=True)
    )
    await session.commit()
    return CustomExerciseResponse.model_validate(exercise)


@router.delete("/exercises/{exercise_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_exercise(exercise_id: UUID, member: HubMember, session: SessionDep) -> None:
    await gym_service.archive_custom_exercise(session, member, exercise_id)
    await session.commit()


@router.get("/routines")
async def list_routines(member: HubMember, session: SessionDep) -> list[RoutineResponse]:
    routines = await gym_service.list_routines(session, member)
    times = await session_service.last_times(
        session, member, [line for routine in routines for line in routine.exercises]
    )
    return [_routine(routine, times) for routine in routines]


@router.put("/routines/{routine_id}")
async def save_routine(
    routine_id: UUID, body: SaveRoutineRequest, member: HubMember, session: SessionDep
) -> RoutineResponse:
    routine = await gym_service.save_routine(
        session, member, routine_id,
        fields=body.model_dump(exclude={"exercises"}),
        lines=[line.model_dump() for line in body.exercises],
    )
    times = await session_service.last_times(session, member, routine.exercises)
    response = _routine(routine, times)
    await session.commit()
    return response


@router.delete("/routines/{routine_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_routine(routine_id: UUID, member: HubMember, session: SessionDep) -> None:
    await gym_service.archive_routine(session, member, routine_id)
    await session.commit()


@router.get("/sessions")
async def list_sessions(
    member: HubMember,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1)] = 50,
    cursor: str | None = None,
) -> SessionListResponse:
    try:
        after = None if cursor is None else session_service.decode_cursor(cursor)
    except MalformedCursorError:
        raise HTTPException(status_code=422, detail="Malformed cursor") from None
    page = min(limit, 200)
    # The extra row only tells whether there is more.
    rows = await session_service.list_sessions(session, member, page + 1, after)
    last = rows[page - 1] if len(rows) > page else None
    return SessionListResponse(
        items=[SessionSummaryResponse.model_validate(row) for row in rows[:page]],
        next_cursor=(
            None if last is None
            else session_service.encode_cursor(Place(last.started_at, last.id))
        ),
    )


@router.get("/sessions/active")
async def get_active_session(member: HubMember, session: SessionDep) -> SessionResponse | None:
    found = await session_service.active_session(session, member)
    return None if found is None else await _session(session, member, found)


@router.get("/sessions/{session_id}")
async def get_gym_session(
    session_id: UUID, member: HubMember, session: SessionDep
) -> SessionResponse:
    found = await session_service.get_session(session, member, session_id)
    return await _session(session, member, found)


@router.put("/sessions/{session_id}")
async def save_gym_session(
    session_id: UUID, body: SaveSessionRequest, member: HubMember, session: SessionDep
) -> SessionResponse:
    saved = await session_service.save_session(
        session, member, session_id, body.revision,
        fields=body.model_dump(exclude={"revision", "exercises"}),
        lines=[line.model_dump() for line in body.exercises],
    )
    response = await _session(session, member, saved)
    await session.commit()
    return response


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_gym_session(session_id: UUID, member: HubMember, session: SessionDep) -> None:
    await session_service.delete_session(session, member, session_id)
    await session.commit()


@router.get("/settings")
async def get_gym_settings(member: HubMember, session: SessionDep) -> GymSettingsBody:
    unit = await gym_service.weight_unit(session, member)
    return GymSettingsBody.model_validate({"weight_unit": unit})


@router.put("/settings")
async def save_gym_settings(
    body: GymSettingsBody, member: HubMember, session: SessionDep
) -> GymSettingsBody:
    await gym_service.set_weight_unit(session, member, body.weight_unit)
    await session.commit()
    return body
