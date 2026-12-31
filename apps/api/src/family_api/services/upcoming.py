"""What a member has to pay soon. Derived on every read, never stored.

Debts and cards carry their own due dates. A recurring expense has none, so it
is expected one step after the latest time it was recorded; a series that was
not recorded again for over a week past that date is taken as cancelled.
"""

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.dates import add_months
from family_api.db.models.household import HouseholdMember
from family_api.db.models.seeded import Category
from family_api.db.models.transaction import Transaction
from family_api.services import credit_cards, debts

WINDOW_DAYS = 30
STALE_AFTER_DAYS = 7
# The longest step (31 days) plus the days a series may run late.
_LOOKBACK_DAYS = 31 + STALE_AFTER_DAYS


@dataclass(frozen=True)
class UpcomingItem:
    kind: Literal["debt", "card", "recurring"]
    source_id: UUID
    name: str
    due_on: date
    amount_minor: int | None
    category_id: UUID | None = None
    category_name: str | None = None
    frequency: str | None = None


async def _debts(session: AsyncSession, member_id: UUID, today: date) -> list[UpcomingItem]:
    items = []
    for debt, figures in await debts.list_debts_with_figures(session, member_id, today):
        due_on = figures.standing.next_due_on
        if due_on is None:
            continue
        plan = figures.installments
        items.append(
            UpcomingItem(
                "debt", debt.id, debt.name, due_on,
                plan.next_amount_minor if plan else debt.minimum_payment_minor,
            )
        )
    return items


async def _cards(session: AsyncSession, member_id: UUID, today: date) -> list[UpcomingItem]:
    items = []
    for card in await credit_cards.list_cards(session, member_id):
        figures = await credit_cards.card_figures(session, card, today)
        statement = figures.latest_statement
        if statement is None or figures.balance.outstanding_minor <= 0:
            continue
        # Past the limit date with the minimum covered, nothing is left to chase.
        if statement.payment_due_on < today and figures.balance.remaining_minimum_minor == 0:
            continue
        items.append(
            UpcomingItem(
                "card", card.id, card.nickname, statement.payment_due_on,
                figures.balance.outstanding_minor,
            )
        )
    return items


async def _recurring(
    session: AsyncSession, member: HouseholdMember, today: date
) -> list[UpcomingItem]:
    rows = await session.execute(
        select(Transaction, Category.name)
        .join(Category, Category.id == Transaction.category_id)
        .where(
            Transaction.household_id == member.household_id,
            Transaction.member_id == member.id,
            Transaction.kind == "expense",
            Transaction.source == "manual",
            Transaction.frequency.in_(("monthly", "biweekly")),
            Transaction.occurred_on >= today - timedelta(days=_LOOKBACK_DAYS),
        )
        .order_by(Transaction.occurred_on.desc(), Transaction.created_at.desc())
    )
    latest: dict[object, tuple[Transaction, str]] = {}
    for transaction, category in rows:
        name = (transaction.name or "").strip().casefold()
        # Unnamed rows of one category are told apart by what they cost.
        key = name or (transaction.category_id, transaction.amount_minor)
        latest.setdefault(key, (transaction, category))

    items = []
    for transaction, category in latest.values():
        due_on = (
            add_months(transaction.occurred_on, 1)
            if transaction.frequency == "monthly"
            else transaction.occurred_on + timedelta(days=14)
        )
        if due_on < today - timedelta(days=STALE_AFTER_DAYS):
            continue
        items.append(
            UpcomingItem(
                "recurring", transaction.id, (transaction.name or "").strip() or category,
                due_on, transaction.amount_minor,
                transaction.category_id, category, transaction.frequency,
            )
        )
    return items


async def list_upcoming(
    session: AsyncSession, member: HouseholdMember, today: date
) -> list[UpcomingItem]:
    """Overdue debts and cards, then whatever falls due in the next 30 days."""
    items = [
        *await _debts(session, member.id, today),
        *await _cards(session, member.id, today),
        *await _recurring(session, member, today),
    ]
    horizon = today + timedelta(days=WINDOW_DAYS)
    return sorted(
        (item for item in items if item.due_on <= horizon),
        key=lambda item: (item.due_on, item.name.casefold()),
    )
