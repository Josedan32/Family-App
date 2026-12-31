from datetime import date
from typing import Literal, Self
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from family_api.schemas.amounts import PositiveAmount


class CreateGoalRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    target_amount_minor: PositiveAmount
    target_date: date | None = None
    priority: Literal["alta", "media", "baja"] = "media"


class UpdateGoalRequest(BaseModel):
    """Only the fields sent change. A null date takes it away."""

    name: str | None = Field(default=None, min_length=1, max_length=80)
    target_amount_minor: PositiveAmount | None = None
    target_date: date | None = None
    priority: Literal["alta", "media", "baja"] | None = None

    @model_validator(mode="after")
    def only_the_date_is_cleared(self) -> Self:
        for name in self.model_fields_set - {"target_date"}:
            if getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        return self


class UseGoalRequest(BaseModel):
    # Defaults to today: most people mark it right after spending.
    used_on: date | None = None


class CreateEntryRequest(BaseModel):
    kind: Literal["deposit", "withdrawal"]
    amount_minor: PositiveAmount
    occurred_on: date
    note: str | None = None


class SavingsEntryResponse(BaseModel):
    id: UUID
    kind: Literal["deposit", "withdrawal"]
    amount_minor: int
    occurred_on: date
    note: str | None
    currency: str


class SavingsGoalResponse(BaseModel):
    id: UUID
    name: str
    target_amount_minor: int
    target_date: date | None
    priority: Literal["alta", "media", "baja"]
    balance_minor: int
    progress: float
    currency: str
    days_remaining: int | None
    is_overdue: bool
    state: Literal["completado", "en_progreso", "usada"]
    used_on: date | None


class SavingsSummaryResponse(BaseModel):
    """Total balance across all goals. No goal names, no goal count."""

    total_balance_minor: int
    currency: str
