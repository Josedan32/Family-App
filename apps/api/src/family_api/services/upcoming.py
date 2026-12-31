"""What a member has to pay soon. Derived on every read, never stored.

Debts and cards carry their own due dates. A recurring expense takes the next
date of its rule, so one that is paused or deleted is not expected.
"""

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import HouseholdMember
from family_api.services import credit_cards, debts, recurring_rules

WINDOW_DAYS = 30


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


async def _recurring(session: AsyncSession, member: HouseholdMember) -> list[UpcomingItem]:
    items = []
    for rule, categories in await recurring_rules.list_rules(session, member):
        if rule.kind != "expense" or not rule.is_active:
            continue
        category_id, category = categories[0] if categories else (None, None)
        items.append(
            UpcomingItem(
                "recurring", rule.id, (rule.name or "").strip() or category or "",
                rule.next_on, rule.amount_minor, category_id, category, rule.frequency,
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
        *await _recurring(session, member),
    ]
    horizon = today + timedelta(days=WINDOW_DAYS)
    return sorted(
        (item for item in items if item.due_on <= horizon),
        key=lambda item: (item.due_on, item.name.casefold()),
    )
