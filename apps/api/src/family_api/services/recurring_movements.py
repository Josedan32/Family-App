"""The movements the rules create, once a day.

It shares the daily job of the notices (`daily_job`). A day without it is made up
the next time: every date from `next_on` up to today gets its own movement.
"""

import logging
from collections.abc import Sequence
from datetime import timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.recurring import RecurringRule, RecurringRuleCategory
from family_api.db.models.transaction import Transaction
from family_api.db.models.transaction_category import TransactionCategory
from family_api.ids import new_id
from family_api.periods import now_in, today_in
from family_api.recurring_dates import next_date

logger = logging.getLogger(__name__)


async def _due_rules(factory: async_sessionmaker[AsyncSession]) -> Sequence[UUID]:
    """Those that may be due: each one checks again with its household's date."""
    # No place is more than a day ahead of UTC.
    latest = now_in("UTC").date() + timedelta(days=1)
    async with factory() as session:
        rules = await session.scalars(
            select(RecurringRule.id)
            .join(HouseholdMember, HouseholdMember.id == RecurringRule.member_id)
            .where(
                RecurringRule.is_active,
                RecurringRule.next_on <= latest,
                HouseholdMember.status == "active",
            )
            .order_by(RecurringRule.next_on, RecurringRule.id)
        )
        return rules.all()


async def _add_movement(
    session: AsyncSession, rule: RecurringRule, category_ids: Sequence[UUID]
) -> bool:
    """False when that date already has its movement."""
    movement_id = await session.scalar(
        insert(Transaction)
        .values(
            id=new_id(), household_id=rule.household_id, member_id=rule.member_id,
            kind=rule.kind, category_id=category_ids[0], amount_minor=rule.amount_minor,
            occurred_on=rule.next_on, name=rule.name, note=rule.note, source="manual",
            is_recurring=True, frequency=rule.frequency, payment_method=rule.payment_method,
            recurring_rule_id=rule.id, recurring_on=rule.next_on,
        )
        .on_conflict_do_nothing(constraint="uq_transaction_recurring_date")
        .returning(Transaction.id)
    )
    if movement_id is None:
        return False
    # An archived category stays: it is still the one the member chose.
    session.add_all(
        TransactionCategory(
            id=new_id(), household_id=rule.household_id,
            transaction_id=movement_id, category_id=category_id,
        )
        for category_id in category_ids
    )
    await session.flush()
    return True


async def _create_due(session: AsyncSession, rule_id: UUID) -> int:
    # A second run at the same time waits here, then finds the date moved on.
    row = (
        await session.execute(
            select(RecurringRule, Household.timezone)
            .join(HouseholdMember, HouseholdMember.id == RecurringRule.member_id)
            .join(Household, Household.id == RecurringRule.household_id)
            .where(
                RecurringRule.id == rule_id,
                RecurringRule.is_active,
                HouseholdMember.status == "active",
            )
            .with_for_update(of=RecurringRule)
        )
    ).one_or_none()
    if row is None:
        return 0
    rule, timezone = row
    today = today_in(timezone)
    category_ids = (
        await session.scalars(
            select(RecurringRuleCategory.category_id)
            .where(RecurringRuleCategory.rule_id == rule_id)
            .order_by(RecurringRuleCategory.position)
        )
    ).all()
    created = 0
    while rule.next_on <= today:
        created += await _add_movement(session, rule, category_ids)
        rule.next_on = next_date(
            rule.frequency, rule.starts_on, rule.next_on + timedelta(days=1)
        )
    await session.commit()
    return created


async def create_all_due(factory: async_sessionmaker[AsyncSession]) -> None:
    created = failed = 0
    for rule_id in await _due_rules(factory):
        try:
            async with factory() as session:
                created += await _create_due(session, rule_id)
        except Exception as error:
            # The type only: a database error quotes its parameters.
            logger.error("Recurring rule left for the next run: %s", type(error).__name__)
            failed += 1
    logger.info("Recurring movements: %d created, %d rules failed", created, failed)
