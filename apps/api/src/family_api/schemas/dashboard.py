from typing import Literal
from uuid import UUID

from pydantic import BaseModel


class ModuleCell(BaseModel):
    """One module on one member's card.

    `total_minor` is ABSENT (not null, not zero) when the level is `private`.
    A null would distinguish "private" from "empty", which is itself a
    disclosure (docs/visibility-rules.md §3.2).
    """

    level: str
    total_minor: int | None = None


class CategoryAmount(BaseModel):
    category_name: str
    amount_minor: int


class CategoryBreakdown(BaseModel):
    """The breakdown for a viewer who resolves to `full`."""

    level: Literal["full"] = "full"
    rows: list[CategoryAmount]


class WithheldCategoryBreakdown(BaseModel):
    """The breakdown for everyone else. It has no `rows` field.

    A summary may not carry a category breakdown of any kind
    (docs/visibility-rules.md §3.1), and an empty list would still disclose
    "no expenses", which is a figure (§3.2).
    """

    level: Literal["summary", "private"]


class HouseholdTotals(BaseModel):
    income_minor: int
    expenses_minor: int
    savings_minor: int
    # Household-ledger expenses (HouseholdExpense), not the sum of members'
    # personal expense transactions above — see docstring on
    # services.dashboard.build_dashboard. Always visible: this is a
    # household-wide total, the same exemption as the totals it sits beside.
    # Named distinctly from `MemberCard.expenses_by_category` (a different
    # population: personal Transaction expenses) to keep the two from being
    # confused at the schema level, not just in a UI caption.
    household_ledger_expenses_by_category: list[CategoryAmount]


class ContributionSummary(BaseModel):
    goal_amount_minor: int
    collected_minor: int
    progress: float


class PotSummary(BaseModel):
    collected_minor: int
    spent_minor: int
    balance_minor: int


class MemberCard(BaseModel):
    member_id: UUID
    display_name: str
    relationship: str | None
    photo_url: str | None
    income: ModuleCell
    expenses: ModuleCell
    savings: ModuleCell
    debts: ModuleCell
    expenses_by_category: CategoryBreakdown | WithheldCategoryBreakdown


class DashboardResponse(BaseModel):
    period: str
    currency: str
    household: HouseholdTotals
    contribution: ContributionSummary | None
    pot: PotSummary
    members: list[MemberCard]
