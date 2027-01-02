"""Taking what is personal from one household to another.

A person has one membership for each household they have been in, and only one
that is not inactive. Everything they own hangs from the last one they took up.
Moving points those rows at the new membership. What the household shares stays
with the old one, which is kept so its history still says who did what.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid5

from sqlalchemy import ColumnElement, case, delete, func, literal, or_, select, update
from sqlalchemy.dialects.postgresql import UUID as PgUUID
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from family_api.db.models.areas import Area
from family_api.db.models.budget import CategoryBudget
from family_api.db.models.contribution import Contribution
from family_api.db.models.credit_card import (
    CreditCard,
    CreditCardPayment,
    CreditCardPurchase,
    CreditCardStatement,
)
from family_api.db.models.debt import Debt, DebtPayment
from family_api.db.models.gym import (
    GymCustomExercise,
    GymRoutine,
    GymRoutineExercise,
    GymRoutineSet,
    GymSession,
    GymSessionExercise,
    GymSet,
    GymSettings,
)
from family_api.db.models.household import Household, HouseholdMember, InviteCode
from family_api.db.models.household_expense import HouseholdExpense
from family_api.db.models.lists import MemberList
from family_api.db.models.loan import MemberLoan
from family_api.db.models.notes import Note
from family_api.db.models.notice import NoticeLog
from family_api.db.models.plan import PlanLine, PlanSection, Subcategory
from family_api.db.models.recurring import RecurringRule, RecurringRuleCategory
from family_api.db.models.savings import SavingsEntry, SavingsGoal
from family_api.db.models.seeded import Category, VisibilitySetting
from family_api.db.models.transaction import Transaction
from family_api.db.models.transaction_category import TransactionCategory
from family_api.db.models.travel import TravelPlace
from family_api.errors import (
    CurrencyMismatchError,
    DomainError,
    LastAdminError,
    OpenFamilyLoanError,
)
from family_api.ids import new_id

# Rows that name their member. Movements another module wrote stay: see `_copy_mirrors`.
PERSONAL: tuple[Any, ...] = (
    Transaction, RecurringRule, CategoryBudget, CreditCard, Debt, SavingsGoal,
    PlanSection, PlanLine, Subcategory,
    GymSettings, GymCustomExercise, GymRoutine, GymRoutineExercise, GymRoutineSet,
    GymSession, GymSessionExercise, GymSet, TravelPlace, MemberList, Area, Note,
    NoticeLog,
)
# `list_items` names neither household nor member, so it goes with its list.
# Rows that only name the one they are part of.
PARTS: tuple[tuple[Any, InstrumentedAttribute[UUID]], ...] = (
    (TransactionCategory, TransactionCategory.transaction_id),
    (CreditCardPurchase, CreditCardPurchase.card_id),
    (CreditCardPayment, CreditCardPayment.card_id),
    (CreditCardStatement, CreditCardStatement.card_id),
    (DebtPayment, DebtPayment.debt_id),
    (SavingsEntry, SavingsEntry.goal_id),
)
_WHOLE: dict[Any, Any] = {
    TransactionCategory: Transaction, CreditCardPurchase: CreditCard,
    CreditCardPayment: CreditCard, CreditCardStatement: CreditCard,
    DebtPayment: Debt, SavingsEntry: SavingsGoal, RecurringRuleCategory: RecurringRule,
}
# What belongs to the household. A new table goes here or above: a test checks.
STAYS = frozenset({
    "categories", "chores", "chore_cycles", "chore_cycle_views", "chore_assignments",
    "member_absences", "effort_adjustments", "contribution_periods", "contribution_pledges",
    "contributions", "household_expenses", "member_loans", "member_loan_payments",
    "invite_codes", "visibility_settings",
})
# Written by a record the household keeps.
_SHARED_SOURCES = ("contribution", "household_expense", "loan", "loan_payment")
_OPEN_LOAN = ("pending", "partially_paid")
# A copy's id comes from its original's, so coming back finds it again.
_COPIES = UUID("5b0d3c52-6a0e-4c0e-9a57-0f6f0f7f5a11")


@dataclass(frozen=True)
class Luggage:
    """How much goes along, and the category names the new household will see."""

    goes: dict[str, int]
    new_categories: list[str]


async def last_membership(session: AsyncSession, user_id: UUID) -> HouseholdMember | None:
    """The one that holds what is theirs, whether or not they are still in it."""
    found: HouseholdMember | None = await session.scalar(
        select(HouseholdMember)
        .where(HouseholdMember.user_id == user_id)
        .order_by(HouseholdMember.joined_at.desc(), HouseholdMember.id.desc())
        .limit(1)
        .execution_options(populate_existing=True)
    )
    return found


async def lock_households(session: AsyncSession, *household_ids: UUID) -> None:
    """In one order for everyone, so two people trading places never block each other."""
    await session.execute(
        select(Household.id)
        .where(Household.id.in_(household_ids))
        .order_by(Household.id)
        .with_for_update()
    )


async def _others(session: AsyncSession, member: HouseholdMember) -> Sequence[str]:
    """The roles of everyone else still in the household."""
    return (
        await session.scalars(
            select(HouseholdMember.role).where(
                HouseholdMember.household_id == member.household_id,
                HouseholdMember.status == "active",
                HouseholdMember.id != member.id,
            )
        )
    ).all()


async def leaves_it_empty(session: AsyncSession, member: HouseholdMember) -> bool:
    return member.status == "active" and not await _others(session, member)


async def why_not(
    session: AsyncSession, member: HouseholdMember, currency: str
) -> DomainError | None:
    """What holds `member` from taking their things to a household in `currency`."""
    household = await session.get_one(Household, member.household_id)
    if household.currency != currency:
        return CurrencyMismatchError()
    loan = await session.scalar(
        select(MemberLoan.id)
        .where(
            or_(
                MemberLoan.lender_member_id == member.id,
                MemberLoan.borrower_member_id == member.id,
            ),
            MemberLoan.status.in_(_OPEN_LOAN),
        )
        .limit(1)
    )
    if loan is not None:
        return OpenFamilyLoanError()
    if member.status == "active" and member.role == "admin":
        others = await _others(session, member)
        if others and "admin" not in others:
            return LastAdminError()
    return None


def _owned_by(model: Any, member_id: UUID) -> ColumnElement[bool]:
    whole = _WHOLE.get(model)
    if whole is None:
        return model.member_id == member_id  # type: ignore[no-any-return]
    link = model.rule_id if model is RecurringRuleCategory else dict(PARTS)[model]
    return link.in_(
        select(whole.id).where(whole.member_id == member_id)
    )


_WITH_CATEGORY = (
    Transaction, TransactionCategory, RecurringRuleCategory, CategoryBudget,
    CreditCardPurchase, Subcategory, PlanLine,
)


async def _match_categories(
    session: AsyncSession, member: HouseholdMember, household_id: UUID | None
) -> tuple[dict[UUID, UUID], list[Category]]:
    """Each category `member` uses and the new household's own, and those it lacks.

    No two become the same one: a movement or a budget cannot hold it twice.
    """
    used: set[UUID] = set()
    for model in _WITH_CATEGORY:
        rows = await session.scalars(
            select(model.category_id).where(_owned_by(model, member.id)).distinct()
        )
        used.update(row for row in rows if row is not None)
    mine = (
        await session.scalars(
            select(Category).where(Category.id.in_(used)).order_by(Category.kind, Category.name)
        )
    ).all()
    theirs: Sequence[Category] = []
    if household_id is not None:
        theirs = (
            await session.scalars(
                select(Category)
                .where(Category.household_id == household_id)
                .order_by(Category.name)
            )
        ).all()
    exact = {(c.kind, c.name): c.id for c in theirs}
    found = {c.id: exact[c.kind, c.name] for c in mine if (c.kind, c.name) in exact}
    taken = set(found.values())
    missing = []
    for category in mine:
        if category.id in found:
            continue
        alike = next(
            (
                c.id for c in theirs
                if c.kind == category.kind and c.id not in taken
                and c.name.casefold() == category.name.casefold()
            ),
            None,
        )
        if alike is None:
            missing.append(category)
        else:
            found[category.id] = alike
            taken.add(alike)
    return found, missing


async def personal_records(session: AsyncSession, member: HouseholdMember) -> dict[str, int]:
    counted: dict[str, Any] = {
        "movements": Transaction, "credit_cards": CreditCard, "debts": Debt,
        "savings_goals": SavingsGoal, "recurring_rules": RecurringRule,
        "budgets": CategoryBudget, "gym_routines": GymRoutine, "gym_sessions": GymSession,
        "travel_places": TravelPlace, "lists": MemberList, "areas": Area, "notes": Note,
    }
    # What is in the trash goes too, but the screen counts the pages that are seen.
    return {
        name: await session.scalar(
            select(func.count()).select_from(model).where(
                model.member_id == member.id,
                *([Note.deleted_at.is_(None)] if model is Note else []),
            )
        ) or 0
        for name, model in counted.items()
    }


async def luggage(
    session: AsyncSession, member: HouseholdMember, household_id: UUID
) -> Luggage:
    goes = await personal_records(session, member)
    _, missing = await _match_categories(session, member, household_id)
    return Luggage(goes=goes, new_categories=sorted({c.name for c in missing}))


async def shared_records(session: AsyncSession, member: HouseholdMember) -> dict[str, int]:
    counted = {
        "contributions": Contribution.member_id == member.id,
        "household_expenses": HouseholdExpense.paid_by_member_id == member.id,
        "loans": or_(
            MemberLoan.lender_member_id == member.id, MemberLoan.borrower_member_id == member.id
        ),
    }
    return {
        name: await session.scalar(select(func.count()).where(mine)) or 0
        for name, mine in counted.items()
    }


def _copy_id(original: UUID) -> UUID:
    return uuid5(_COPIES, str(original))


async def _mirrors(session: AsyncSession, member: HouseholdMember) -> Sequence[Transaction]:
    return (
        await session.scalars(
            select(Transaction).where(
                Transaction.member_id == member.id, Transaction.source.in_(_SHARED_SOURCES)
            )
        )
    ).all()


def _take_plan(to: Transaction, of: Transaction) -> None:
    to.plan_line_id, of.plan_line_id = of.plan_line_id, None
    to.plan_month, of.plan_month = of.plan_month, None
    to.subcategory_id, of.subcategory_id = of.subcategory_id, None


async def _copy_mirrors(session: AsyncSession, member: HouseholdMember) -> None:
    """The movement behind a contribution stays with it, and the money was still
    spent: the person takes a movement of their own that says the same."""
    mirrors = await _mirrors(session, member)
    chosen: dict[UUID, list[UUID]] = {}
    for link in await session.scalars(
        select(TransactionCategory)
        .where(TransactionCategory.transaction_id.in_([m.id for m in mirrors]))
        .order_by(TransactionCategory.id)
    ):
        chosen.setdefault(link.transaction_id, []).append(link.category_id)
    copies = []
    for mirror in mirrors:
        copy = Transaction(
            id=_copy_id(mirror.id), household_id=mirror.household_id, member_id=member.id,
            kind=mirror.kind, category_id=mirror.category_id, amount_minor=mirror.amount_minor,
            occurred_on=mirror.occurred_on, name=mirror.name, note=mirror.note,
            payment_method=mirror.payment_method, created_at=mirror.created_at,
        )
        _take_plan(copy, mirror)
        copies.append(copy)
    session.add_all(copies)
    await session.flush()
    session.add_all(
        TransactionCategory(
            id=new_id(), household_id=member.household_id,
            transaction_id=_copy_id(original), category_id=category_id,
        )
        for original, categories in chosen.items()
        for category_id in categories
    )
    await session.flush()


async def _drop_copies(
    session: AsyncSession, source: HouseholdMember, target: HouseholdMember
) -> None:
    """Back where the originals are, the copies would count the money twice."""
    originals = {_copy_id(m.id): m for m in await _mirrors(session, target)}
    copies = (
        await session.scalars(
            select(Transaction).where(
                Transaction.id.in_(originals), Transaction.member_id == source.id
            )
        )
    ).all()
    for copy in copies:
        _take_plan(originals[copy.id], copy)
    await session.flush()
    await session.execute(delete(Transaction).where(Transaction.id.in_([c.id for c in copies])))


def _untouched(model: Any) -> dict[str, Any]:
    """Moving a row is not editing it."""
    return {"updated_at": model.updated_at} if hasattr(model, "updated_at") else {}


async def _move_categories(
    session: AsyncSession, source: HouseholdMember, household_id: UUID
) -> None:
    found, missing = await _match_categories(session, source, household_id)
    for category in missing:
        created = Category(
            id=new_id(), household_id=household_id, kind=category.kind, name=category.name,
            icon=category.icon, is_system=category.is_system, archived_at=category.archived_at,
        )
        session.add(created)
        found[category.id] = created.id
    await session.flush()
    if not found:
        return
    targets = {old: literal(new, PgUUID(as_uuid=True)) for old, new in found.items()}
    for model in _WITH_CATEGORY:
        mine = _owned_by(model, source.id)
        if model is Transaction:
            mine &= Transaction.source.not_in(_SHARED_SOURCES)
        if model is TransactionCategory:
            mine = TransactionCategory.transaction_id.in_(
                select(Transaction.id).where(
                    Transaction.member_id == source.id,
                    Transaction.source.not_in(_SHARED_SOURCES),
                )
            )
        await session.execute(
            update(model)
            .where(mine, model.category_id.in_(found))
            .values(category_id=case(targets, value=model.category_id), **_untouched(model))
            .execution_options(synchronize_session=False)
        )


async def _move_rows(
    session: AsyncSession, source: HouseholdMember, target: HouseholdMember
) -> None:
    for model in PERSONAL:
        mine = model.member_id == source.id
        if model is Transaction:
            mine &= Transaction.source.not_in(_SHARED_SOURCES)
        await session.execute(
            update(model)
            .where(mine)
            .values(
                household_id=target.household_id, member_id=target.id, **_untouched(model)
            )
            .execution_options(synchronize_session=False)
        )
    for model, link in PARTS:
        whole = _WHOLE[model]
        await session.execute(
            update(model)
            .where(
                link.in_(select(whole.id).where(whole.member_id == target.id)),
                model.household_id != target.household_id,
            )
            .values(household_id=target.household_id, **_untouched(model))
            .execution_options(synchronize_session=False)
        )


async def take_place(
    session: AsyncSession, user_id: UUID, household_id: UUID, role: str
) -> HouseholdMember:
    """Their membership of that household: the one they had, or a new one."""
    member: HouseholdMember | None = await session.scalar(
        select(HouseholdMember).where(
            HouseholdMember.household_id == household_id, HouseholdMember.user_id == user_id
        )
    )
    if member is None:
        member = HouseholdMember(id=new_id(), household_id=household_id, user_id=user_id)
        session.add(member)
    member.role = role
    member.status = "active"
    # Also on coming back: the last one taken up is the one that holds their things.
    member.joined_at = datetime.now(UTC)
    await session.flush()
    return member


async def leave(session: AsyncSession, member: HouseholdMember) -> None:
    """Nobody can enter a household left empty: no one there could receive them."""
    if member.status == "inactive":
        return
    if await leaves_it_empty(session, member):
        await session.execute(
            update(InviteCode)
            .where(
                InviteCode.household_id == member.household_id, InviteCode.revoked_at.is_(None)
            )
            .values(revoked_at=datetime.now(UTC))
        )
    member.status = "inactive"
    await session.flush()


async def carry(
    session: AsyncSession, source: HouseholdMember, target: HouseholdMember
) -> None:
    """Everything of `source` becomes `target`'s, and nobody there sees it yet."""
    await _drop_copies(session, source, target)
    await _copy_mirrors(session, source)
    await _move_categories(session, source, target.household_id)
    await _move_rows(session, source, target)
    await session.execute(
        update(VisibilitySetting)
        .where(VisibilitySetting.member_id == target.id)
        .values(level="private", updated_at=func.now())
        .execution_options(synchronize_session=False)
    )
