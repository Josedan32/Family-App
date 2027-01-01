"""Which line of the plan, and which month, a movement belongs to.

Used by whatever records a movement, so it knows nothing about the figures.
"""

from collections.abc import Collection, Mapping
from dataclasses import dataclass
from datetime import date
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.dates import add_months
from family_api.db.models.credit_card import CreditCard, CreditCardPurchase
from family_api.db.models.household import HouseholdMember
from family_api.db.models.plan import PlanLine, PlanSection, Subcategory
from family_api.db.models.transaction import Transaction
from family_api.errors import DomainError, NotFoundError

# Income that arrives up to this day is for the month it arrives in.
_LAST_DAY_OF_THE_MONTH_STARTED = 15


class PlanLineMismatchError(DomainError):
    type_slug = "plan_line_mismatch"
    status = 422
    title = "Ese presupuesto no recibe este movimiento"


class SubcategoryMismatchError(DomainError):
    type_slug = "subcategory_mismatch"
    status = 422
    title = "Esa subcategoría es de otra categoría"


class PurchaseNotPlannedError(DomainError):
    type_slug = "purchase_not_planned"
    status = 422
    title = "Esta compra ya cuenta en el pago de la tarjeta"


@dataclass(frozen=True)
class Place:
    """What the member chose. Without a month, the one the date belongs to."""

    line_id: UUID | None = None
    month: date | None = None
    subcategory_id: UUID | None = None


def month_of(day: date) -> date:
    return day.replace(day=1)


def is_active(line: PlanLine, month: date) -> bool:
    return (
        line.starts_month <= month
        and (line.ends_month is None or month <= line.ends_month)
        and (not line.months or month.month in line.months)
    )


def home_month(line: PlanLine, day: date) -> date:
    """A salary that counts for the next month belongs to the one about to
    start, or to the one that just did when it arrives late."""
    month = month_of(day)
    if line.counts_next_month and day.day > _LAST_DAY_OF_THE_MONTH_STARTED:
        return add_months(month, 1)
    return month


def takes(section_kind: str, line: PlanLine, kind: str) -> bool:
    """Savings and reserved money are never recorded as movements."""
    if kind == "income":
        return section_kind == "income"
    return section_kind in ("bill", "spend") and not line.is_reserved


async def _own_line(
    session: AsyncSession, member: HouseholdMember, line_id: UUID
) -> tuple[PlanLine, str]:
    row = (
        await session.execute(
            select(PlanLine, PlanSection.kind)
            .join(PlanSection, PlanSection.id == PlanLine.section_id)
            .where(PlanLine.id == line_id, PlanLine.member_id == member.id)
        )
    ).one_or_none()
    if row is None:
        raise NotFoundError
    return row[0], row[1]


async def own_subcategory(
    session: AsyncSession, member: HouseholdMember, subcategory_id: UUID
) -> Subcategory:
    found = await session.scalar(
        select(Subcategory).where(
            Subcategory.id == subcategory_id, Subcategory.member_id == member.id
        )
    )
    if found is None:
        raise NotFoundError
    return found


async def _put(
    session: AsyncSession, member: HouseholdMember, row: Transaction | CreditCardPurchase,
    kind: str, day: date, category_ids: Collection[UUID], place: Place,
) -> None:
    if place.subcategory_id is not None:
        chosen = await own_subcategory(session, member, place.subcategory_id)
        if chosen.category_id not in category_ids:
            raise SubcategoryMismatchError
    month = place.month
    if place.line_id is not None:
        line, section_kind = await _own_line(session, member, place.line_id)
        month = month or home_month(line, day)
        if not takes(section_kind, line, kind) or not is_active(line, month):
            raise PlanLineMismatchError
    row.plan_line_id, row.plan_month = place.line_id, month
    row.subcategory_id = place.subcategory_id
    await session.flush()


async def place_transaction(
    session: AsyncSession, member: HouseholdMember, transaction: Transaction,
    category_ids: Collection[UUID], place: Place,
) -> None:
    await _put(
        session, member, transaction, transaction.kind, transaction.occurred_on,
        category_ids, place,
    )


async def place_purchase(
    session: AsyncSession, member: HouseholdMember, purchase: CreditCardPurchase, place: Place
) -> None:
    """Only one paid in full at the next statement. The rest already counts
    when the card is paid."""
    counted = purchase.kind == "purchase" and purchase.installments_total is None
    if place.line_id is not None and not counted:
        raise PurchaseNotPlannedError
    categories = [purchase.category_id] if purchase.category_id else []
    await _put(
        session, member, purchase, "expense", purchase.purchased_on, categories, place
    )


async def follow_changes(
    session: AsyncSession, member: HouseholdMember, transaction: Transaction,
    category_ids: Collection[UUID], changes: Mapping[str, Any], *, moved: bool,
) -> None:
    """After an edit. What the member did not choose again gives way: a new date
    brings its own month, and a new category drops the old subcategory."""
    line_id = changes.get("plan_line_id", transaction.plan_line_id)
    month = changes.get(
        "plan_month",
        None if moved or "plan_line_id" in changes else transaction.plan_month,
    )
    subcategory_id = changes.get("subcategory_id", transaction.subcategory_id)
    if subcategory_id is not None and "subcategory_id" not in changes:
        kept = await own_subcategory(session, member, subcategory_id)
        if kept.category_id not in category_ids:
            subcategory_id = None
    if line_id is not None and "plan_line_id" not in changes:
        line, _ = await _own_line(session, member, line_id)
        if not is_active(line, month or home_month(line, transaction.occurred_on)):
            line_id = month = None
    await place_transaction(
        session, member, transaction, category_ids, Place(line_id, month, subcategory_id)
    )


async def names_for(
    session: AsyncSession, rows: Collection[Transaction]
) -> dict[UUID, str]:
    """The names of the lines and the subcategories those movements have."""
    lines = {row.plan_line_id for row in rows if row.plan_line_id}
    subcategories = {row.subcategory_id for row in rows if row.subcategory_id}
    names: dict[UUID, str] = {}
    if lines:
        found = await session.execute(
            select(PlanLine.id, PlanLine.name).where(PlanLine.id.in_(lines))
        )
        names |= {line_id: name for line_id, name in found}
    if subcategories:
        found = await session.execute(
            select(Subcategory.id, Subcategory.name).where(Subcategory.id.in_(subcategories))
        )
        names |= {subcategory_id: name for subcategory_id, name in found}
    return names


async def place_existing(
    session: AsyncSession, member: HouseholdMember, source: str, movement_id: UUID,
    line_id: UUID | None, month: date | None,
) -> None:
    """Any movement of the member's own, the ones another module wrote included:
    its amount and its date stay with that module."""
    row: Transaction | CreditCardPurchase | None
    if source == "card_purchase":
        row = await session.scalar(
            select(CreditCardPurchase)
            .join(CreditCard, CreditCard.id == CreditCardPurchase.card_id)
            .where(CreditCardPurchase.id == movement_id, CreditCard.member_id == member.id)
        )
    else:
        row = await session.scalar(
            select(Transaction).where(
                Transaction.id == movement_id, Transaction.member_id == member.id
            )
        )
    if row is None:
        raise NotFoundError
    subcategory_id = row.subcategory_id
    # Its subcategory stays as it is, whatever category it hangs from.
    place = Place(line_id, month)
    if isinstance(row, CreditCardPurchase):
        await place_purchase(session, member, row, place)
    else:
        await place_transaction(session, member, row, [], place)
    row.subcategory_id = subcategory_id
    await session.flush()
