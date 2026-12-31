from datetime import date
from typing import Literal, Self
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from family_api.schemas.amounts import PositiveAmount
from family_api.schemas.transaction import CategoryRef

RuleFrequency = Literal["monthly", "biweekly"]


class UpdateRecurringRuleRequest(BaseModel):
    """Only the fields sent change. A null name or note takes it away."""

    amount_minor: PositiveAmount | None = None
    category_ids: list[UUID] | None = Field(default=None, min_length=1)
    name: str | None = Field(default=None, max_length=120)
    note: str | None = None
    payment_method: Literal["cash", "nequi", "bancolombia"] | None = None
    frequency: RuleFrequency | None = None
    next_on: date | None = None

    @model_validator(mode="after")
    def _only_texts_are_cleared(self) -> Self:
        for field in self.model_fields_set - {"name", "note"}:
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


class RecurringRuleResponse(BaseModel):
    id: UUID
    kind: str
    categories: list[CategoryRef]
    amount_minor: int
    currency: str
    name: str | None
    note: str | None
    payment_method: str
    frequency: str
    starts_on: date
    next_on: date
    is_active: bool
