from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from family_api.schemas.amounts import PositiveAmount
from family_api.schemas.finance_summary import MonthlySummaryResponse
from family_api.schemas.transaction import CategoryRef


class HubAccessResponse(BaseModel):
    enabled: bool


class SetBudgetRequest(BaseModel):
    amount_minor: PositiveAmount


class BudgetLimitResponse(BaseModel):
    category_id: UUID
    amount_minor: int


class CategorySlice(BaseModel):
    """`category_id` is null for the grouped tail."""

    model_config = ConfigDict(from_attributes=True)

    category_id: UUID | None
    name: str
    amount_minor: int
    share_bp: int


class MonthPoint(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    period: str
    income_minor: int
    expenses_minor: int
    savings_balance_minor: int


class BudgetLine(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    category_id: UUID
    name: str
    limit_minor: int | None
    spent_minor: int
    card_spent_minor: int
    used_bp: int | None
    exceeded: bool
    over_minor: int


class FinanceOverviewResponse(BaseModel):
    period: str
    currency: str
    summary: MonthlySummaryResponse
    categories: list[CategorySlice]
    months: list[MonthPoint]
    budgets: list[BudgetLine]
    uncategorized_card_minor: int
    category_usage: list[UUID]


class UpcomingItemResponse(BaseModel):
    """Only ever the caller's own: there is no summary variant to leak."""

    kind: Literal["debt", "card", "recurring"]
    source_id: UUID
    name: str
    due_on: date
    amount_minor: int | None
    currency: str
    category: CategoryRef | None
    frequency: str | None
    overdue: bool


class UpcomingResponse(BaseModel):
    items: list[UpcomingItemResponse]
