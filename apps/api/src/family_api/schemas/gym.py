from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from family_api.services.exercise_catalog import Equipment, Measure, Muscle

WeightUnit = Literal["lb", "kg"]
ExerciseName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
]
RoutineName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
]
Note = Annotated[
    str | None, Field(max_length=1000), AfterValidator(lambda v: (v or "").strip() or None)
]


class GymSettingsBody(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    weight_unit: WeightUnit


class CatalogExerciseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    key: str
    name: str
    name_en: str
    aliases: list[str]
    primary_muscles: list[Muscle]
    secondary_muscles: list[Muscle]
    equipment: Equipment
    category: str
    level: str
    measure: Measure
    drawing: str | None = Field(description="Names its picture files. null: it has none")
    poses: int = Field(description="2 when it shows the start and the finish")


class ExerciseGuideResponse(BaseModel):
    """How to do it. Apart from the list, which would weigh three times as much."""

    model_config = ConfigDict(from_attributes=True)

    instructions: list[str]
    tips: list[str]


class CreateCustomExerciseRequest(BaseModel):
    name: ExerciseName
    primary_muscle: Muscle
    secondary_muscles: list[Muscle] = Field(default=[], max_length=17)
    equipment: Equipment
    measure: Measure


class UpdateCustomExerciseRequest(BaseModel):
    """Only the fields sent change, and none accepts null."""

    name: ExerciseName | None = None
    primary_muscle: Muscle | None = None
    secondary_muscles: list[Muscle] | None = Field(default=None, max_length=17)
    equipment: Equipment | None = None
    measure: Measure | None = None

    @model_validator(mode="after")
    def _nothing_is_cleared(self) -> Self:
        for name in self.model_fields_set:
            if getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        return self


class CustomExerciseResponse(CreateCustomExerciseRequest):
    model_config = ConfigDict(from_attributes=True)

    id: UUID


class ExercisesResponse(BaseModel):
    catalog: list[CatalogExerciseResponse]
    custom: list[CustomExerciseResponse]


def _check_range(low: int | None, high: int | None, name: str) -> None:
    if (low is None) != (high is None):
        raise ValueError(f"{name} needs both ends or none")
    if low is not None and high is not None and high < low:
        raise ValueError(f"{name} is upside down")


class RoutineExerciseBody(BaseModel):
    exercise_key: str | None = Field(default=None, max_length=120)
    custom_exercise_id: UUID | None = None
    sets: int = Field(ge=1, le=30)
    target_min: int | None = Field(default=None, ge=1, le=7200)
    target_max: int | None = Field(default=None, ge=1, le=7200)
    rir_min: int | None = Field(default=None, ge=0, le=10)
    rir_max: int | None = Field(default=None, ge=0, le=10)
    failure_sets: int = Field(default=0, ge=0)
    rest_seconds: int | None = Field(default=None, ge=0, le=3600)
    start_weight_g: int | None = Field(default=None, ge=0, le=2_000_000)
    note: Note = None

    @model_validator(mode="after")
    def _makes_sense(self) -> Self:
        if (self.exercise_key is None) == (self.custom_exercise_id is None):
            raise ValueError("a line has one exercise: from the catalog or your own")
        _check_range(self.target_min, self.target_max, "target")
        _check_range(self.rir_min, self.rir_max, "rir")
        if self.failure_sets > self.sets:
            raise ValueError("more sets to failure than sets")
        return self


class SaveRoutineRequest(BaseModel):
    name: RoutineName
    weekday: int | None = Field(default=None, ge=0, le=6, description="0 is Monday")
    notes: Note = None
    exercises: list[RoutineExerciseBody] = Field(max_length=60)


class RoutineExerciseResponse(BaseModel):
    """`name`, `measure` and `equipment` come from the exercise, archived or not."""

    model_config = ConfigDict(from_attributes=True)

    exercise_key: str | None
    custom_exercise_id: UUID | None
    name: str
    measure: Measure
    equipment: Equipment
    sets: int
    target_min: int | None
    target_max: int | None
    rir_min: int | None
    rir_max: int | None
    failure_sets: int
    rest_seconds: int | None
    start_weight_g: int | None
    note: str | None


class RoutineResponse(BaseModel):
    id: UUID
    name: str
    weekday: int | None
    notes: str | None
    exercises: list[RoutineExerciseResponse]
