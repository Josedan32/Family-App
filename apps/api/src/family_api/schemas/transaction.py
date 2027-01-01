from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from family_api.schemas.amounts import PositiveAmount
from family_api.schemas.months import Month


class CategoryRef(BaseModel):
    id: UUID
    name: str


class PlanPlaceFields(BaseModel):
    """Where it sits in the owner's plan. Without a month, the one of its date."""

    plan_line_id: UUID | None = None
    plan_month: Month | None = None
    subcategory_id: UUID | None = None


class CreateTransactionRequest(PlanPlaceFields):
    kind: Literal["income", "expense"]
    category_ids: list[UUID] = Field(min_length=1)
    amount_minor: PositiveAmount
    occurred_on: date
    name: str | None = Field(default=None, max_length=120)
    note: str | None = None
    is_recurring: bool = False
    frequency: Literal["monthly", "once", "biweekly"] | None = None
    payment_method: Literal["cash", "nequi", "bancolombia"] = "cash"

    @model_validator(mode="after")
    def recurring_requires_frequency(self) -> "CreateTransactionRequest":
        if self.is_recurring and self.frequency is None:
            raise ValueError("A recurring transaction needs a frequency")
        if not self.is_recurring and self.frequency is not None:
            raise ValueError("frequency is only set on recurring transactions")
        return self


class UpdateTransactionRequest(PlanPlaceFields):
    """Every field optional: an omitted field is left as it is, and a null one
    about the plan takes it out.

    Recurrence is validated against the resulting row in the service, since
    `is_recurring: true` alone is valid for a row that already has a
    frequency and invalid for one that does not.
    """

    category_ids: list[UUID] | None = Field(default=None, min_length=1)
    amount_minor: PositiveAmount | None = None
    occurred_on: date | None = None
    name: str | None = Field(default=None, max_length=120)
    note: str | None = None
    is_recurring: bool | None = None
    frequency: Literal["monthly", "once", "biweekly"] | None = None
    payment_method: Literal["cash", "nequi", "bancolombia"] | None = None


class TransactionResponse(BaseModel):
    id: UUID
    kind: str
    categories: list[CategoryRef]
    amount_minor: int
    currency: str
    occurred_on: date
    name: str | None
    note: str | None
    source: str
    is_recurring: bool
    frequency: str | None
    payment_method: str


class TransactionListResponse(BaseModel):
    items: list[TransactionResponse]
    next_cursor: str | None


class OwnTransactionResponse(TransactionResponse):
    """What only the owner is told: the rules and the plan are private, whatever
    they share.

    `recurring_on` alone means that its rule was deleted.
    """

    recurring_rule_id: UUID | None
    recurring_on: date | None
    plan_line: CategoryRef | None
    plan_month: Month | None
    subcategory: CategoryRef | None


class OwnTransactionListResponse(BaseModel):
    items: list[OwnTransactionResponse]
    next_cursor: str | None


class MoneyTotalResponse(BaseModel):
    """A summary is exactly one number plus the period it covers.

    docs/visibility-rules.md §3.1: no counts, no breakdowns, no statistics, no
    dates beyond the period bounds, no pagination metadata. Adding a field to
    this model is a security change — read that section first.
    """

    period: str
    total_minor: int
    currency: str
