"""The monthly plan. Only its owner ever receives any of this."""

from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints

from family_api.schemas.amounts import AmountOrZero, PositiveAmount
from family_api.schemas.months import Month
from family_api.schemas.transaction import CategoryRef
from family_api.services.plan import LineInput

Name40 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
Name80 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
SectionKind = Literal["income", "bill", "debt", "spend", "save"]


class LineFields(BaseModel):
    name: Name80
    amount_minor: PositiveAmount
    due_day: int | None = Field(default=None, ge=1, le=31)
    ends_month: Month | None = None
    # Of the year, 1 to 12. None means every month.
    months: list[Annotated[int, Field(ge=1, le=12)]] | None = Field(
        default=None, min_length=1, max_length=12
    )
    category_id: UUID | None = None
    subcategory_id: UUID | None = None
    goal_id: UUID | None = None
    counts_next_month: bool = False
    is_reserved: bool = False

    def line(self, starts_month: date) -> LineInput:
        return LineInput(
            starts_month=starts_month,
            **{name: getattr(self, name) for name in LineFields.model_fields},
        )


class CreateLineRequest(LineFields):
    section_id: UUID
    starts_month: Month
    recurring_rule_id: UUID | None = None


class ChangeLineRequest(LineFields):
    """Whole, not only what changed. `period` is the month it is changed from."""

    period: Month
    scope: Literal["onward", "only"]


class StartLineRequest(LineFields):
    kind: Literal["income", "bill", "spend", "save"]
    recurring_rule_id: UUID | None = None


class StartPlanRequest(BaseModel):
    period: Month
    lines: list[StartLineRequest] = Field(max_length=100)


class PreviewPlanRequest(BaseModel):
    period: Month
    income_minor: AmountOrZero
    out_minor: list[AmountOrZero] = Field(max_length=100)


class PreviewPlanResponse(BaseModel):
    left_minor: int
    debts_minor: int
    currency: str


class SectionRequest(BaseModel):
    id: UUID | None = None
    name: Name40
    kind: SectionKind


class SaveSectionsRequest(BaseModel):
    """All of them, in order."""

    sections: list[SectionRequest] = Field(min_length=1, max_length=30)


class SectionResponse(BaseModel):
    id: UUID
    name: str
    kind: SectionKind


class PlaceMovementRequest(BaseModel):
    plan_line_id: UUID | None
    period: Month | None = None


class CreateSubcategoryRequest(BaseModel):
    category_id: UUID
    name: Name40


class RenameSubcategoryRequest(BaseModel):
    name: Name40


class SubcategoryResponse(BaseModel):
    id: UUID
    category_id: UUID
    name: str


class CreatedLineResponse(BaseModel):
    id: UUID


class PlanMovementResponse(BaseModel):
    source: Literal[
        "transaction", "card_purchase", "debt_payment", "card_payment", "savings_entry"
    ]
    id: UUID
    kind: Literal["income", "expense"]
    name: str
    amount_minor: int
    occurred_on: date
    # "card" for a purchase by credit card.
    payment_method: Literal["cash", "nequi", "bancolombia", "card"] | None
    category: CategoryRef | None
    subcategory: CategoryRef | None


class PlanCategoryRef(CategoryRef):
    icon: str | None


class PlanGoalResponse(BaseModel):
    id: UUID
    name: str
    target_minor: int
    balance_minor: int


class PlanLineResponse(BaseModel):
    """`source_id` is the line, the debt, the card or the goal. Only a line of
    `source` "plan" is changed here; the others change in their own module."""

    key: str
    source: Literal["plan", "debt", "card", "goal"]
    source_id: UUID
    name: str
    planned_minor: int
    real_minor: int
    remaining_minor: int
    over_minor: int
    used_bp: int
    counted_minor: int
    due_on: date | None
    done: bool
    done_on: date | None
    late: bool
    near: bool
    is_estimate: bool
    movements: list[PlanMovementResponse]
    goal: PlanGoalResponse | None
    due_day: int | None = None
    starts_month: Month | None = None
    ends_month: Month | None = None
    months: list[int] | None = None
    counts_next_month: bool = False
    is_reserved: bool = False
    category: PlanCategoryRef | None = None
    subcategory: CategoryRef | None = None


class PlanSectionResponse(SectionResponse):
    total_minor: int
    lines: list[PlanLineResponse]


class PlanNextResponse(BaseModel):
    name: str
    due_on: date


class MonthPlanResponse(BaseModel):
    period: Month
    currency: str
    today: date
    # None until the member makes a plan.
    starts_month: Month | None
    sections: list[PlanSectionResponse]
    unplanned: list[PlanMovementResponse]
    unplanned_income_minor: int
    unplanned_expenses_minor: int
    left_minor: int
    done_count: int
    total_count: int
    pending_minor: int
    next: PlanNextResponse | None
