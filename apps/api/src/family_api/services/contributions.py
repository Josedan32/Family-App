from datetime import date
from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.contribution import (
    Contribution,
    ContributionPeriod,
    ContributionPledge,
)
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.seeded import Category
from family_api.db.models.transaction import Transaction
from family_api.db.models.transaction_category import TransactionCategory
from family_api.errors import DomainError, ForbiddenRoleError, NotFoundError
from family_api.ids import new_id
from family_api.services.households import CONTRIBUTION_CATEGORY
from family_api.services.members import require_admin


class PeriodClosedError(DomainError):
    type_slug = "period_closed"
    status = 409
    title = "El periodo está cerrado"


class PeriodExistsError(DomainError):
    type_slug = "period_exists"
    status = 409
    title = "Ya existe un periodo para ese mes"


class PeriodAlreadyOpenError(DomainError):
    type_slug = "period_already_open"
    status = 409
    title = "Ya hay un periodo abierto. Ciérralo primero"


async def _lock_household(session: AsyncSession, household_id: UUID) -> None:
    """Opening and reopening wait for each other here, so two requests at once
    cannot both find that nothing is open."""
    await session.execute(
        select(Household.id).where(Household.id == household_id).with_for_update()
    )


async def open_period(
    session: AsyncSession,
    member: HouseholdMember,
    period_month: date,
    goal_amount_minor: int,
) -> ContributionPeriod:
    """Only one period is ever open at once: `get_open_period` assumes it."""
    require_admin(member)
    await _lock_household(session, member.household_id)
    month = period_month.replace(day=1)
    repeated = await session.scalar(
        select(ContributionPeriod.id).where(
            ContributionPeriod.household_id == member.household_id,
            ContributionPeriod.period_month == month,
        )
    )
    if repeated is not None:
        raise PeriodExistsError
    if await get_open_period(session, member.household_id) is not None:
        raise PeriodAlreadyOpenError
    period = ContributionPeriod(
        id=new_id(), household_id=member.household_id, period_month=month,
        goal_amount_minor=goal_amount_minor, status="open",
    )
    session.add(period)
    await session.flush()
    return period


async def list_periods(
    session: AsyncSession, member: HouseholdMember, status: str | None = None
) -> list[ContributionPeriod]:
    stmt = select(ContributionPeriod).where(
        ContributionPeriod.household_id == member.household_id
    )
    if status is not None:
        stmt = stmt.where(ContributionPeriod.status == status)
    return list(
        await session.scalars(stmt.order_by(ContributionPeriod.period_month.desc()))
    )


async def get_open_period(
    session: AsyncSession, household_id: UUID
) -> ContributionPeriod | None:
    period = await session.scalar(
        select(ContributionPeriod)
        .where(
            ContributionPeriod.household_id == household_id,
            ContributionPeriod.status == "open",
        )
        .order_by(ContributionPeriod.period_month.desc())
    )
    return period


async def _load_period(
    session: AsyncSession, member: HouseholdMember, period_id: UUID
) -> ContributionPeriod:
    period = await session.scalar(
        select(ContributionPeriod).where(
            ContributionPeriod.id == period_id,
            ContributionPeriod.household_id == member.household_id,
        )
    )
    if period is None:
        raise NotFoundError
    return period


async def update_period(
    session: AsyncSession,
    member: HouseholdMember,
    period_id: UUID,
    goal_amount_minor: int | None,
) -> ContributionPeriod:
    require_admin(member)
    period = await _load_period(session, member, period_id)
    if period.status == "closed":
        raise PeriodClosedError
    if goal_amount_minor is not None:
        period.goal_amount_minor = goal_amount_minor
    await session.flush()
    return period


async def close_period(
    session: AsyncSession, member: HouseholdMember, period_id: UUID
) -> ContributionPeriod:
    require_admin(member)
    period = await _load_period(session, member, period_id)
    period.status = "closed"
    await session.flush()
    return period


async def reopen_period(
    session: AsyncSession, member: HouseholdMember, period_id: UUID
) -> ContributionPeriod:
    """Refused while another period is open, like `open_period`."""
    require_admin(member)
    await _lock_household(session, member.household_id)
    period = await _load_period(session, member, period_id)
    if period.status == "open":
        return period
    currently_open = await get_open_period(session, member.household_id)
    if currently_open is not None and currently_open.id != period.id:
        raise PeriodAlreadyOpenError
    period.status = "open"
    await session.flush()
    return period


async def set_pledges(
    session: AsyncSession,
    member: HouseholdMember,
    period_id: UUID,
    pledges: list[tuple[UUID, int]],
) -> None:
    """Replaces the whole set. A PUT of an empty list clears all pledges."""
    require_admin(member)
    period = await _load_period(session, member, period_id)
    if period.status == "closed":
        raise PeriodClosedError

    member_ids = {member_id for member_id, _ in pledges}
    if member_ids:
        # A foreign member id would be a cross-household reference the FK
        # alone does not catch: that member exists, just not here.
        found = set(
            await session.scalars(
                select(HouseholdMember.id).where(
                    HouseholdMember.id.in_(member_ids),
                    HouseholdMember.household_id == member.household_id,
                )
            )
        )
        if found != member_ids:
            raise NotFoundError

    await session.execute(
        delete(ContributionPledge).where(ContributionPledge.period_id == period.id)
    )
    for member_id, expected in pledges:
        session.add(
            ContributionPledge(
                id=new_id(), household_id=period.household_id, period_id=period.id,
                member_id=member_id, expected_amount_minor=expected,
            )
        )
    await session.flush()


async def period_totals(
    session: AsyncSession, period_id: UUID
) -> tuple[int, dict[UUID, int], dict[UUID, int]]:
    """Returns (collected, contributed_by_member, pledged_by_member)."""
    collected = await session.scalar(
        select(func.coalesce(func.sum(Contribution.amount_minor), 0)).where(
            Contribution.period_id == period_id
        )
    )
    contributed_rows = (
        await session.execute(
            select(Contribution.member_id, func.sum(Contribution.amount_minor))
            .where(Contribution.period_id == period_id)
            .group_by(Contribution.member_id)
        )
    ).all()
    pledged_rows = (
        await session.execute(
            select(ContributionPledge.member_id, ContributionPledge.expected_amount_minor)
            .where(ContributionPledge.period_id == period_id)
        )
    ).all()
    return (
        int(collected or 0),
        {member_id: int(total) for member_id, total in contributed_rows},
        {member_id: int(expected) for member_id, expected in pledged_rows},
    )


async def _contribution_category(session: AsyncSession, household_id: UUID) -> Category:
    category = await session.scalar(
        select(Category).where(
            Category.household_id == household_id,
            Category.kind == "expense",
            Category.name == CONTRIBUTION_CATEGORY,
        )
    )
    if category is None:
        raise NotFoundError
    return category


async def _chosen_categories(
    session: AsyncSession, household_id: UUID, category_ids: list[UUID], system: Category
) -> list[Category]:
    """The member's extra categories, in the order given, without the system
    one or duplicates. Any id that is not an expense category of this
    household is a 404, like every other cross-household reference."""
    wanted = list(dict.fromkeys(cid for cid in category_ids if cid != system.id))
    if not wanted:
        return []
    found = {
        c.id: c
        for c in await session.scalars(
            select(Category).where(
                Category.id.in_(wanted),
                Category.household_id == household_id,
                Category.kind == "expense",
            )
        )
    }
    if len(found) != len(wanted):
        raise NotFoundError
    return [found[cid] for cid in wanted]


def _attach(
    session: AsyncSession, household_id: UUID, transaction_id: UUID, categories: list[Category]
) -> None:
    for category in categories:
        session.add(
            TransactionCategory(
                id=new_id(), household_id=household_id,
                transaction_id=transaction_id, category_id=category.id,
            )
        )


async def record_contribution(
    session: AsyncSession,
    member: HouseholdMember,
    period_id: UUID,
    amount_minor: int,
    paid_on: date,
    note: str | None,
    category_ids: list[UUID] | None = None,
) -> Contribution:
    """Write the contribution AND the contributor's personal expense atomically.

    INV-D-01 / FR-M4-05: either both rows exist or neither does. The caller
    commits; every write below is inside that one transaction, so an error
    anywhere rolls back both.

    `category_ids` are the member's OPTIONAL, ADDITIONAL categories — attached
    via `TransactionCategory` after the fixed system category, never replacing
    it as the transaction's own `category_id` or as its first category.
    """
    if member.role == "guest":
        raise ForbiddenRoleError

    period = await _load_period(session, member, period_id)
    if period.status == "closed":
        raise PeriodClosedError

    category = await _contribution_category(session, member.household_id)
    chosen = await _chosen_categories(
        session, member.household_id, category_ids or [], category
    )

    contribution_id = new_id()
    transaction = Transaction(
        id=new_id(), household_id=member.household_id, member_id=member.id,
        kind="expense", category_id=category.id, amount_minor=amount_minor,
        occurred_on=paid_on, note=note,
        source="contribution", source_id=contribution_id,
    )
    session.add(transaction)
    await session.flush()
    _attach(session, member.household_id, transaction.id, [category])
    await session.flush()
    _attach(session, member.household_id, transaction.id, chosen)
    await session.flush()

    contribution = Contribution(
        id=contribution_id, household_id=member.household_id, period_id=period.id,
        member_id=member.id, amount_minor=amount_minor, paid_on=paid_on, note=note,
        expense_transaction_id=transaction.id,
    )
    session.add(contribution)
    await session.flush()
    return contribution


async def chosen_category_ids(
    session: AsyncSession, contributions: list[Contribution]
) -> dict[UUID, list[UUID]]:
    """Each contribution's member-chosen categories, read in one query from
    its mirrored expense — everything except the fixed system category."""
    if not contributions:
        return {}
    by_transaction = {c.expense_transaction_id: c.id for c in contributions}
    rows = await session.execute(
        select(TransactionCategory.transaction_id, TransactionCategory.category_id)
        .join(Transaction, Transaction.id == TransactionCategory.transaction_id)
        .where(
            TransactionCategory.transaction_id.in_(by_transaction),
            TransactionCategory.category_id != Transaction.category_id,
        )
        .order_by(TransactionCategory.created_at, TransactionCategory.id)
    )
    result: dict[UUID, list[UUID]] = {c.id: [] for c in contributions}
    for transaction_id, category_id in rows:
        result[by_transaction[transaction_id]].append(category_id)
    return result


async def list_own_contributions(
    session: AsyncSession, member: HouseholdMember, period_id: UUID
) -> list[Contribution]:
    period = await _load_period(session, member, period_id)
    stmt = (
        select(Contribution)
        .where(Contribution.period_id == period.id, Contribution.member_id == member.id)
        .order_by(Contribution.paid_on.desc())
    )
    return list(await session.scalars(stmt))


async def update_contribution(
    session: AsyncSession,
    actor: HouseholdMember,
    contribution_id: UUID,
    amount_minor: int | None,
    paid_on: date | None,
    note: str | None,
    category_ids: list[UUID] | None = None,
) -> Contribution:
    """Updates the contribution AND its mirrored expense atomically — same
    discipline as `record_contribution` (INV-D-01): one write, both rows."""
    contribution = await session.scalar(
        select(Contribution).where(
            Contribution.id == contribution_id,
            Contribution.household_id == actor.household_id,
        )
    )
    if contribution is None:
        raise NotFoundError
    if contribution.member_id != actor.id and actor.role != "admin":
        raise ForbiddenRoleError

    period = await session.get(ContributionPeriod, contribution.period_id)
    assert period is not None
    if period.status == "closed":
        raise PeriodClosedError

    transaction = await session.get(Transaction, contribution.expense_transaction_id)
    assert transaction is not None

    if amount_minor is not None:
        contribution.amount_minor = amount_minor
        transaction.amount_minor = amount_minor
    if paid_on is not None:
        contribution.paid_on = paid_on
        transaction.occurred_on = paid_on
    if note is not None:
        contribution.note = note
        transaction.note = note
    if category_ids is not None:
        system = await _contribution_category(session, actor.household_id)
        chosen = await _chosen_categories(session, actor.household_id, category_ids, system)
        await session.execute(
            delete(TransactionCategory).where(
                TransactionCategory.transaction_id == transaction.id,
                TransactionCategory.category_id != transaction.category_id,
            )
        )
        await session.flush()
        _attach(session, actor.household_id, transaction.id, chosen)

    await session.flush()
    return contribution


async def delete_contribution(
    session: AsyncSession, actor: HouseholdMember, contribution_id: UUID
) -> None:
    """Removes the contribution and its mirrored expense atomically (FR-M4-06).

    Order matters: the contribution holds an ON DELETE RESTRICT FK to the
    transaction, so the contribution must go first.
    """
    contribution = await session.scalar(
        select(Contribution).where(
            Contribution.id == contribution_id,
            Contribution.household_id == actor.household_id,
        )
    )
    if contribution is None:
        raise NotFoundError
    if contribution.member_id != actor.id and actor.role != "admin":
        raise ForbiddenRoleError

    transaction_id = contribution.expense_transaction_id
    await session.delete(contribution)
    await session.flush()

    transaction = await session.get(Transaction, transaction_id)
    if transaction is not None:
        await session.delete(transaction)
    await session.flush()
