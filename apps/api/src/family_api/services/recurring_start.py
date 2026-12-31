"""Starting the rule of a movement recorded by hand.

Apart from `recurring_rules`, which needs `transactions`, because recording a
movement needs this.
"""

from collections.abc import Sequence
from datetime import date, timedelta
from uuid import UUID

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.recurring import RecurringRule, RecurringRuleCategory
from family_api.db.models.transaction import Transaction
from family_api.ids import new_id
from family_api.periods import today_in
from family_api.recurring_dates import next_date


async def household_today(session: AsyncSession, member: HouseholdMember) -> date:
    household = await session.get(Household, member.household_id)
    assert household is not None
    return today_in(household.timezone)


async def set_categories(
    session: AsyncSession, rule_id: UUID, category_ids: Sequence[UUID]
) -> None:
    await session.execute(
        delete(RecurringRuleCategory).where(RecurringRuleCategory.rule_id == rule_id)
    )
    session.add_all(
        RecurringRuleCategory(rule_id=rule_id, category_id=category_id, position=position)
        for position, category_id in enumerate(category_ids)
    )
    await session.flush()


async def start_from(
    session: AsyncSession,
    member: HouseholdMember,
    transaction: Transaction,
    category_ids: Sequence[UUID],
) -> None:
    """The rule of a movement recorded by hand, which counts as its first.

    Months already gone are never filled: the member may have recorded them.
    """
    assert transaction.frequency is not None
    first = transaction.occurred_on
    today = await household_today(session, member)
    rule = RecurringRule(
        id=new_id(), household_id=member.household_id, member_id=member.id,
        kind=transaction.kind, amount_minor=transaction.amount_minor,
        name=transaction.name, note=transaction.note,
        payment_method=transaction.payment_method, frequency=transaction.frequency,
        starts_on=first, is_active=True,
        next_on=next_date(transaction.frequency, first, max(today, first + timedelta(days=1))),
    )
    session.add(rule)
    await session.flush()
    await set_categories(session, rule.id, category_ids)
    transaction.recurring_rule_id = rule.id
    transaction.recurring_on = first
    await session.flush()
