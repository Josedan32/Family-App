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


class HouseholdLedger(BaseModel):
    """Shared money only: never a sum of members' personal figures, from which
    a private one could be recovered (docs/visibility-rules.md §6).

    The breakdown is of HouseholdExpense, a different population from
    `MemberCard.expenses_by_category` (personal expense transactions).
    """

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
    household: HouseholdLedger
    contribution: ContributionSummary | None
    pot: PotSummary
    members: list[MemberCard]
