"""The rules of recurring movements: what repeats, and from when.

A rule belongs to one member; anyone else's is a 404, for an administrator too.
A movement keeps its own life: changing a rule never changes one that exists.
"""

from collections.abc import Sequence
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import HouseholdMember
from family_api.db.models.recurring import RecurringRule, RecurringRuleCategory
from family_api.db.models.seeded import Category
from family_api.errors import DomainError, NotFoundError
from family_api.recurring_dates import next_date
from family_api.services.recurring_start import household_today, set_categories
from family_api.services.transactions import resolve_categories

RuleWithCategories = tuple[RecurringRule, list[tuple[UUID, str]]]


class NextDateInThePastError(DomainError):
    type_slug = "next_date_in_the_past"
    status = 422
    title = "La próxima fecha no puede ser anterior a hoy"


async def _with_categories(
    session: AsyncSession, rules: Sequence[RecurringRule]
) -> list[RuleWithCategories]:
    rows = await session.execute(
        select(RecurringRuleCategory.rule_id, Category.id, Category.name)
        .join(Category, Category.id == RecurringRuleCategory.category_id)
        .where(RecurringRuleCategory.rule_id.in_([rule.id for rule in rules]))
        .order_by(RecurringRuleCategory.position)
    )
    categories: dict[UUID, list[tuple[UUID, str]]] = {rule.id: [] for rule in rules}
    for rule_id, category_id, name in rows:
        categories[rule_id].append((category_id, name))
    return [(rule, categories[rule.id]) for rule in rules]


async def list_rules(
    session: AsyncSession, member: HouseholdMember
) -> list[RuleWithCategories]:
    """The next one first, and the paused ones after all of them."""
    rules = await session.scalars(
        select(RecurringRule)
        .where(RecurringRule.member_id == member.id)
        .order_by(RecurringRule.is_active.desc(), RecurringRule.next_on, RecurringRule.id)
    )
    return await _with_categories(session, rules.all())


async def _own_rule(
    session: AsyncSession, member: HouseholdMember, rule_id: UUID
) -> RecurringRule:
    # Locked: the daily job moves `next_on` too.
    rule = await session.scalar(
        select(RecurringRule)
        .where(RecurringRule.id == rule_id, RecurringRule.member_id == member.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if rule is None:
        raise NotFoundError
    return rule


async def update(
    session: AsyncSession, member: HouseholdMember, rule_id: UUID, changes: dict[str, Any]
) -> RuleWithCategories:
    """Only what is in `changes`, and only for the movements still to come."""
    rule = await _own_rule(session, member, rule_id)
    changes = dict(changes)
    category_ids = changes.pop("category_ids", None)
    next_on = changes.pop("next_on", rule.next_on)
    for field, value in changes.items():
        setattr(rule, field, value)

    if next_on != rule.next_on:
        if next_on < await household_today(session, member):
            raise NextDateInThePastError
        # The day they chose is the one that repeats from now on.
        rule.starts_on = rule.next_on = next_on
    elif "frequency" in changes:
        # From the date already announced, so nothing is due sooner than it said.
        rule.next_on = next_date(rule.frequency, rule.starts_on, rule.next_on)

    if category_ids is not None:
        categories = await resolve_categories(session, member, category_ids, rule.kind)
        await set_categories(session, rule.id, [category.id for category in categories])
    await session.flush()
    return (await _with_categories(session, [rule]))[0]


async def pause(
    session: AsyncSession, member: HouseholdMember, rule_id: UUID
) -> RuleWithCategories:
    rule = await _own_rule(session, member, rule_id)
    rule.is_active = False
    await session.flush()
    return (await _with_categories(session, [rule]))[0]


async def resume(
    session: AsyncSession, member: HouseholdMember, rule_id: UUID
) -> RuleWithCategories:
    """Goes on from today. What fell due during the pause is not made up."""
    rule = await _own_rule(session, member, rule_id)
    if not rule.is_active:
        today = await household_today(session, member)
        if rule.next_on < today:
            rule.next_on = next_date(rule.frequency, rule.starts_on, today)
        rule.is_active = True
        await session.flush()
    return (await _with_categories(session, [rule]))[0]


async def remove(session: AsyncSession, member: HouseholdMember, rule_id: UUID) -> None:
    """The movements it created stay, without a rule (`ON DELETE SET NULL`)."""
    await session.delete(await _own_rule(session, member, rule_id))
    await session.flush()
