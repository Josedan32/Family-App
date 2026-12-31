from dataclasses import dataclass
from datetime import date
from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, select, update
from sqlalchemy import select as sa_select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.contribution import Contribution, ContributionPeriod
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.household_expense import HouseholdExpense
from family_api.db.models.seeded import Category
from family_api.db.models.transaction import Transaction
from family_api.db.models.transaction_category import TransactionCategory
from family_api.errors import (
    DomainError,
    ForbiddenRoleError,
    InactiveMemberError,
    NotFoundError,
)
from family_api.ids import new_id
from family_api.services import contributions as contribution_service
from family_api.services.contributions import PeriodClosedError, get_open_period


@dataclass(frozen=True)
class PotFigures:
    collected_minor: int
    spent_minor: int
    balance_minor: int


class InsufficientPotError(DomainError):
    type_slug = "insufficient_pot"
    status = 409
    title = "El pozo del hogar no alcanza"


class NoOpenPeriodError(DomainError):
    type_slug = "no_open_period"
    status = 409
    title = "No hay un periodo de aportes abierto"


async def pot_figures(session: AsyncSession, household_id: UUID) -> PotFigures:
    """Derived, never stored (FR-M4-13).

    `collected` counts only NON-in-kind contributions: an in-kind contribution
    went straight from a member's pocket to an expense and never arrived in the
    pot. Counting it here would report cash the household does not have.
    """
    collected = await session.scalar(
        select(func.coalesce(func.sum(Contribution.amount_minor), 0)).where(
            Contribution.household_id == household_id,
            Contribution.in_kind.is_(False),
        )
    )
    spent = await session.scalar(
        select(func.coalesce(func.sum(HouseholdExpense.amount_minor), 0)).where(
            HouseholdExpense.household_id == household_id,
            HouseholdExpense.funding == "pot",
        )
    )
    collected, spent = int(collected or 0), int(spent or 0)
    return PotFigures(
        collected_minor=collected, spent_minor=spent, balance_minor=collected - spent
    )


async def category_breakdown(
    session: AsyncSession, household_id: UUID, start: date, end: date
) -> list[tuple[str, int]]:
    """Household-ledger expenses summed per category.

    Household expenses stay single-category by design (see the
    `TransactionCategory` model docstring), so this is a plain group-by with
    no multi-category fan-out.
    """
    rows = (
        await session.execute(
            select(Category.name, func.coalesce(func.sum(HouseholdExpense.amount_minor), 0))
            .join(Category, Category.id == HouseholdExpense.category_id)
            .where(
                HouseholdExpense.household_id == household_id,
                HouseholdExpense.occurred_on >= start,
                HouseholdExpense.occurred_on <= end,
            )
            .group_by(Category.name)
            .order_by(func.sum(HouseholdExpense.amount_minor).desc())
        )
    ).all()
    return [(name, int(total)) for name, total in rows]


async def create_expense(
    session: AsyncSession,
    member: HouseholdMember,
    category_id: UUID,
    amount_minor: int,
    occurred_on: date,
    name: str | None,
    note: str | None,
    funding: str,
    paid_by_member_id: UUID | None,
    counts_as_contribution: bool,
    payment_method: str | None = None,
) -> HouseholdExpense:
    """Writes 1, 2 or 3 rows, always in ONE transaction.

      pot                          -> household_expense
      member                       -> household_expense + transaction
      member + counts_as_contribution
                                   -> household_expense + transaction + contribution,
                                      where the contribution points at the SAME
                                      transaction, so the money leaves the
                                      member's ledger exactly once (FR-M4-12).
    """
    if member.role == "guest":
        raise ForbiddenRoleError

    category = await session.scalar(
        sa_select(Category).where(
            Category.id == category_id,
            Category.household_id == member.household_id,
            Category.kind == "expense",
        )
    )
    if category is None:
        raise NotFoundError

    expense_id = new_id()
    transaction_id: UUID | None = None

    if funding == "pot":
        # Lock the household so two concurrent spends cannot both pass the
        # check and overdraw the pot together (INV-D-09).
        await session.execute(
            sa_select(Household.id)
            .where(Household.id == member.household_id)
            .with_for_update()
        )
        figures = await pot_figures(session, member.household_id)
        if amount_minor > figures.balance_minor:
            raise InsufficientPotError
    else:
        # No payer picker in the sheet: omitting it means "I paid it".
        if paid_by_member_id is None:
            paid_by_member_id = member.id

        # You may only record what you yourself paid, unless you are an admin.
        if paid_by_member_id != member.id and member.role != "admin":
            raise ForbiddenRoleError

        payer = await session.get(HouseholdMember, paid_by_member_id)
        if payer is None or payer.household_id != member.household_id:
            raise NotFoundError
        if payer.status != "active":
            raise InactiveMemberError

        transaction = Transaction(
            id=new_id(), household_id=member.household_id, member_id=payer.id,
            kind="expense", category_id=category.id, amount_minor=amount_minor,
            occurred_on=occurred_on, name=name, note=note,
            source="household_expense", source_id=expense_id,
            payment_method=payment_method or "cash",
        )
        session.add(transaction)
        await session.flush()
        transaction_id = transaction.id
        session.add(
            TransactionCategory(
                id=new_id(), household_id=member.household_id,
                transaction_id=transaction.id, category_id=category.id,
            )
        )
        await session.flush()

        if counts_as_contribution:
            period = await get_open_period(session, member.household_id)
            if period is None:
                raise NoOpenPeriodError

            session.add(
                Contribution(
                    id=new_id(), household_id=member.household_id,
                    period_id=period.id, member_id=payer.id,
                    amount_minor=amount_minor, paid_on=occurred_on, note=note,
                    expense_transaction_id=transaction.id,
                    # Counts toward the GOAL, never toward the POT (FR-M4-13).
                    in_kind=True,
                )
            )

    expense = HouseholdExpense(
        id=expense_id, household_id=member.household_id, category_id=category.id,
        amount_minor=amount_minor, occurred_on=occurred_on, name=name, note=note,
        funding=funding, paid_by_member_id=paid_by_member_id,
        expense_transaction_id=transaction_id,
    )
    session.add(expense)
    await session.flush()
    return expense


async def list_expenses(
    session: AsyncSession,
    household_id: UUID,
    start: date,
    end: date,
    funding: str | None = None,
) -> list[tuple[HouseholdExpense, str, str | None, UUID | None]]:
    """Returns (expense, category_name, payer_name, contribution_id)."""
    from family_api.db.models.user import User

    stmt = (
        sa_select(
            HouseholdExpense, Category.name, User.display_name, Contribution.id,
        )
        .join(Category, Category.id == HouseholdExpense.category_id)
        .outerjoin(
            HouseholdMember, HouseholdMember.id == HouseholdExpense.paid_by_member_id
        )
        .outerjoin(User, User.id == HouseholdMember.user_id)
        .outerjoin(
            Contribution,
            Contribution.expense_transaction_id == HouseholdExpense.expense_transaction_id,
        )
        .where(
            HouseholdExpense.household_id == household_id,
            HouseholdExpense.occurred_on >= start,
            HouseholdExpense.occurred_on <= end,
        )
    )
    if funding is not None:
        stmt = stmt.where(HouseholdExpense.funding == funding)
    stmt = stmt.order_by(HouseholdExpense.occurred_on.desc())
    return [
        (expense, category_name, payer_name, contribution_id)
        for expense, category_name, payer_name, contribution_id in await session.execute(stmt)
    ]


async def _editable_expense(
    session: AsyncSession, member: HouseholdMember, expense_id: UUID
) -> HouseholdExpense:
    """Pot expenses are anyone's to correct except a guest's; one that somebody
    paid is only theirs or an admin's. One that counted as a contribution stays
    as it is once that period is closed: its total is settled."""
    if member.role == "guest":
        raise ForbiddenRoleError
    expense = await session.scalar(
        sa_select(HouseholdExpense).where(
            HouseholdExpense.id == expense_id,
            HouseholdExpense.household_id == member.household_id,
        )
    )
    if expense is None:
        raise NotFoundError
    if (
        expense.paid_by_member_id is not None
        and expense.paid_by_member_id != member.id
        and member.role != "admin"
    ):
        raise ForbiddenRoleError
    if expense.expense_transaction_id is not None:
        period_status = await session.scalar(
            sa_select(ContributionPeriod.status)
            .join(Contribution, Contribution.period_id == ContributionPeriod.id)
            .where(Contribution.expense_transaction_id == expense.expense_transaction_id)
        )
        if period_status == "closed":
            raise PeriodClosedError
    return expense


async def _linked_contribution(
    session: AsyncSession, transaction_id: UUID
) -> Contribution | None:
    contribution: Contribution | None = await session.scalar(
        sa_select(Contribution).where(Contribution.expense_transaction_id == transaction_id)
    )
    return contribution


async def _replace_category(
    session: AsyncSession, transaction: Transaction, category_id: UUID
) -> None:
    """Swaps the primary category in place, so it stays the first one. It may
    already be there as an extra one, and a pair cannot be repeated."""
    if category_id == transaction.category_id:
        return
    of_transaction = TransactionCategory.transaction_id == transaction.id
    await session.execute(
        delete(TransactionCategory).where(
            of_transaction, TransactionCategory.category_id == category_id
        )
    )
    await session.execute(
        update(TransactionCategory)
        .where(of_transaction, TransactionCategory.category_id == transaction.category_id)
        .values(category_id=category_id)
    )
    transaction.category_id = category_id


async def _update_mirrors(
    session: AsyncSession,
    transaction_id: UUID,
    expense: HouseholdExpense,
    amount_changed: bool,
) -> None:
    """Brings the payer's own row and the contribution in line with the expense.

    The contribution keeps its period, whatever the new date: moving it would
    change what the household collected in two months.
    """
    transaction = await session.get(Transaction, transaction_id)
    assert transaction is not None
    await _replace_category(session, transaction, expense.category_id)
    transaction.occurred_on = expense.occurred_on
    transaction.name = expense.name
    transaction.note = expense.note
    if amount_changed:
        transaction.amount_minor = expense.amount_minor

    contribution = await _linked_contribution(session, transaction_id)
    if contribution is not None:
        contribution.paid_on = expense.occurred_on
        contribution.note = expense.note
        if amount_changed:
            contribution.amount_minor = expense.amount_minor


async def update_expense(
    session: AsyncSession,
    member: HouseholdMember,
    expense_id: UUID,
    changes: dict[str, Any],
) -> HouseholdExpense:
    """Applies only what `changes` holds; a null name or note takes it away.

    Funding is never accepted, and the amount only from `update_contribution`:
    `UpdateHouseholdExpenseRequest` has neither, because there they would
    silently rewrite the pot balance or someone's personal ledger."""
    expense = await _editable_expense(session, member, expense_id)

    if "category_id" in changes:
        category = await session.scalar(
            sa_select(Category.id).where(
                Category.id == changes["category_id"],
                Category.household_id == member.household_id,
                Category.kind == "expense",
            )
        )
        if category is None:
            raise NotFoundError
    for field, value in changes.items():
        setattr(expense, field, value)
    if expense.expense_transaction_id is not None:
        await _update_mirrors(
            session, expense.expense_transaction_id, expense, "amount_minor" in changes
        )

    await session.flush()
    return expense


async def delete_expense(
    session: AsyncSession, member: HouseholdMember, expense_id: UUID
) -> None:
    """Removes the expense, its mirrored transaction and any in-kind
    contribution, atomically and in FK-safe order."""
    expense = await _editable_expense(session, member, expense_id)
    transaction_id = expense.expense_transaction_id
    await session.delete(expense)
    await session.flush()

    if transaction_id is not None:
        contribution = await _linked_contribution(session, transaction_id)
        if contribution is not None:
            await session.delete(contribution)
            await session.flush()

        transaction = await session.get(Transaction, transaction_id)
        if transaction is not None:
            await session.delete(transaction)
    await session.flush()


async def _expense_behind(
    session: AsyncSession, member: HouseholdMember, contribution_id: UUID
) -> HouseholdExpense | None:
    """The household expense an in-kind contribution came from, for whoever may
    correct it. None for an ordinary contribution."""
    expense_id = await session.scalar(
        sa_select(HouseholdExpense.id)
        .join(
            Contribution,
            Contribution.expense_transaction_id == HouseholdExpense.expense_transaction_id,
        )
        .where(
            Contribution.id == contribution_id,
            Contribution.household_id == member.household_id,
        )
    )
    if expense_id is None:
        return None
    return await _editable_expense(session, member, expense_id)


async def update_contribution(
    session: AsyncSession,
    member: HouseholdMember,
    contribution_id: UUID,
    changes: dict[str, Any],
) -> Contribution:
    """An in-kind contribution is a household expense seen from the other side,
    so it is corrected there and its three rows stay equal. Its categories are
    the expense's own: `category_ids` changes nothing here."""
    expense = await _expense_behind(session, member, contribution_id)
    if expense is None:
        return await contribution_service.update_contribution(
            session, member, contribution_id, changes.get("amount_minor"),
            changes.get("paid_on"), changes.get("note"), changes.get("category_ids"),
        )

    of_expense: dict[str, Any] = {}
    if changes.get("amount_minor") is not None:
        of_expense["amount_minor"] = changes["amount_minor"]
    if changes.get("paid_on") is not None:
        of_expense["occurred_on"] = changes["paid_on"]
    if "note" in changes:
        of_expense["note"] = changes["note"]
    await update_expense(session, member, expense.id, of_expense)

    contribution = await session.get(Contribution, contribution_id)
    assert contribution is not None
    return contribution


async def delete_contribution(
    session: AsyncSession, member: HouseholdMember, contribution_id: UUID
) -> None:
    """An in-kind contribution goes together with its household expense."""
    expense = await _expense_behind(session, member, contribution_id)
    if expense is None:
        await contribution_service.delete_contribution(session, member, contribution_id)
    else:
        await delete_expense(session, member, expense.id)
