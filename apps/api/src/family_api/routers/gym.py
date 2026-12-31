"""Gym, inside the personal hub: only the caller's own data.

Every route here must declare `HubMember` (docs/visibility-rules.md §5.5).
"""

from dataclasses import asdict
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.gym import GymRoutine
from family_api.db.session import get_session
from family_api.errors import NotFoundError
from family_api.schemas.gym import (
    CatalogExerciseResponse,
    CreateCustomExerciseRequest,
    CustomExerciseResponse,
    ExerciseGuideResponse,
    ExercisesResponse,
    GymSettingsBody,
    RoutineExerciseBody,
    RoutineExerciseResponse,
    RoutineResponse,
    SaveRoutineRequest,
    UpdateCustomExerciseRequest,
)
from family_api.security.hub import HubMember
from family_api.services import gym as gym_service
from family_api.services.exercise_catalog import load_catalog

router = APIRouter(prefix="/me/hub/gym", tags=["gym"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _routine(routine: GymRoutine) -> RoutineResponse:
    return RoutineResponse(
        id=routine.id, name=routine.name, weekday=routine.weekday, notes=routine.notes,
        exercises=[
            RoutineExerciseResponse.model_validate({
                **{field: getattr(line, field) for field in RoutineExerciseBody.model_fields},
                **asdict(gym_service.label(line)),
            })
            for line in routine.exercises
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
    return [_routine(r) for r in await gym_service.list_routines(session, member)]


@router.put("/routines/{routine_id}")
async def save_routine(
    routine_id: UUID, body: SaveRoutineRequest, member: HubMember, session: SessionDep
) -> RoutineResponse:
    routine = await gym_service.save_routine(
        session, member, routine_id,
        fields=body.model_dump(exclude={"exercises"}),
        lines=[line.model_dump() for line in body.exercises],
    )
    response = _routine(routine)
    await session.commit()
    return response


@router.delete("/routines/{routine_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_routine(routine_id: UUID, member: HubMember, session: SessionDep) -> None:
    await gym_service.archive_routine(session, member, routine_id)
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
