"""Monthly limits per category, and how much of each is used.

Spending against a limit is the ledger's expenses plus card purchases, each
purchase in full on the day it was made. Debt the card already had and cash
advances are not spending, so they are left out. The monthly summary counts a card
only when it is paid, so a budget can show more than the month's expenses:
`card_spent_minor` is what explains the difference.
"""

from dataclasses import dataclass
from datetime import date
from uuid import UUID

from sqlalchemy import delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.budget import CategoryBudget
from family_api.db.models.credit_card import CreditCard, CreditCardPurchase
from family_api.db.models.household import HouseholdMember
from family_api.db.models.seeded import Category
from family_api.db.models.transaction import Transaction
from family_api.errors import NotFoundError
from family_api.ids import new_id
from family_api.services.transactions import CategoryKindMismatchError


@dataclass(frozen=True)
class BudgetFigures:
    category_id: UUID
    name: str
    limit_minor: int | None
    spent_minor: int
    card_spent_minor: int
    used_bp: int | None
    exceeded: bool
    over_minor: int


def _figures(
    category: Category, limit: int | None, ledger: int, card: int
) -> BudgetFigures:
    spent = ledger + card
    over = max(spent - limit, 0) if limit is not None else 0
    return BudgetFigures(
        category_id=category.id, name=category.name, limit_minor=limit,
        spent_minor=spent, card_spent_minor=card,
        used_bp=spent * 10_000 // limit if limit is not None else None,
        exceeded=over > 0, over_minor=over,
    )


async def _expense_category(
    session: AsyncSession, member: HouseholdMember, category_id: UUID
) -> Category:
    category = await session.scalar(
        select(Category).where(
            Category.id == category_id, Category.household_id == member.household_id
        )
    )
    if category is None:
        raise NotFoundError
    if category.kind != "expense":
        raise CategoryKindMismatchError
    return category


async def set_budget(
    session: AsyncSession, member: HouseholdMember, category_id: UUID, amount_minor: int
) -> None:
    await _expense_category(session, member, category_id)
    # One statement, so two tabs saving at once cannot collide.
    await session.execute(
        insert(CategoryBudget)
        .values(
            id=new_id(), household_id=member.household_id, member_id=member.id,
            category_id=category_id, amount_minor=amount_minor,
        )
        .on_conflict_do_update(
            constraint="uq_category_budget",
            set_={"amount_minor": amount_minor, "updated_at": func.now()},
        )
    )


async def remove_budget(
    session: AsyncSession, member: HouseholdMember, category_id: UUID
) -> None:
    await session.execute(
        delete(CategoryBudget).where(
            CategoryBudget.member_id == member.id, CategoryBudget.category_id == category_id
        )
    )


async def _ledger_spending(
    session: AsyncSession, member_id: UUID, start: date, end: date
) -> dict[UUID, int]:
    """By primary category, so an expense with several counts exactly once."""
    rows = await session.execute(
        select(Transaction.category_id, func.sum(Transaction.amount_minor))
        .where(
            Transaction.member_id == member_id,
            Transaction.kind == "expense",
            Transaction.occurred_on >= start,
            Transaction.occurred_on <= end,
        )
        .group_by(Transaction.category_id)
    )
    return {category_id: int(total) for category_id, total in rows}


async def _card_spending(
    session: AsyncSession, member_id: UUID, start: date, end: date
) -> dict[UUID | None, int]:
    """Cancelled cards included: the money was spent all the same."""
    rows = await session.execute(
        select(CreditCardPurchase.category_id, func.sum(CreditCardPurchase.amount_minor))
        .join(CreditCard, CreditCard.id == CreditCardPurchase.card_id)
        .where(
            CreditCard.member_id == member_id,
            CreditCardPurchase.kind.not_in(("opening", "advance")),
            CreditCardPurchase.purchased_on >= start,
            CreditCardPurchase.purchased_on <= end,
        )
        .group_by(CreditCardPurchase.category_id)
    )
    return {category_id: int(total) for category_id, total in rows}


async def budget_figures(
    session: AsyncSession, member: HouseholdMember, start: date, end: date
) -> tuple[list[BudgetFigures], int]:
    """Every active expense category, the archived ones that still have a limit,
    and what was bought by card without any."""
    limits = {
        budget.category_id: budget.amount_minor
        for budget in await session.scalars(
            select(CategoryBudget).where(CategoryBudget.member_id == member.id)
        )
    }
    categories = await session.scalars(
        select(Category).where(
            Category.household_id == member.household_id,
            Category.kind == "expense",
            or_(Category.archived_at.is_(None), Category.id.in_(limits)),
        )
    )
    ledger = await _ledger_spending(session, member.id, start, end)
    card = await _card_spending(session, member.id, start, end)

    lines = [
        _figures(c, limits.get(c.id), ledger.get(c.id, 0), card.get(c.id, 0))
        for c in categories
    ]
    lines.sort(key=lambda x: (x.limit_minor is None, -x.spent_minor, x.name.casefold()))
    return lines, card.get(None, 0)
