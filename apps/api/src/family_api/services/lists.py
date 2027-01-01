"""The lists of a member, and what is in them. Always the caller's own."""

from collections.abc import Collection
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.credit_card import CreditCard, CreditCardPurchase
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.lists import ListItem, MemberList
from family_api.db.models.transaction import Transaction
from family_api.errors import DomainError, NotFoundError
from family_api.ids import new_id

MAX_LISTS = 100
MAX_ITEMS = 1000

_ONLY_TO_BUY = ("price_minor", "priority", "transaction_id", "card_purchase_id")


class NotForThisListError(DomainError):
    type_slug = "not_for_this_list"
    status = 422
    title = "Ese dato no va en este tipo de lista"


class TooManyListsError(DomainError):
    type_slug = "too_many_lists"
    status = 422
    title = "Llegaste al máximo de 100 listas"


class TooManyItemsError(DomainError):
    type_slug = "too_many_items"
    status = 422
    title = "Una lista guarda máximo 1.000 cosas"


@dataclass
class GroupTotal:
    name: str | None
    todo_minor: int = 0
    done_minor: int = 0


@dataclass(frozen=True)
class ListWithItems:
    id: UUID
    name: str
    kind: str
    icon: str
    currency: str
    items: list[ListItem]

    @property
    def groups(self) -> list[GroupTotal]:
        """In the order their first thing appears."""
        totals: dict[str | None, GroupTotal] = {}
        for item in self.items:
            group = totals.setdefault(item.group_name, GroupTotal(item.group_name))
            if item.status == "done":
                group.done_minor += item.price_minor or 0
            else:
                group.todo_minor += item.price_minor or 0
        return list(totals.values())

    @property
    def to_buy_minor(self) -> int:
        return sum(group.todo_minor for group in self.groups)


async def _with_items(
    session: AsyncSession,
    member: HouseholdMember,
    lists: list[MemberList],
    leave_out: Collection[UUID] = (),
) -> list[ListWithItems]:
    """What was added last goes first, and what came together keeps its order."""
    currency = (await session.get_one(Household, member.household_id)).currency
    items: dict[UUID, list[ListItem]] = {one.id: [] for one in lists}
    for item in await session.scalars(
        select(ListItem)
        .where(ListItem.list_id.in_(items), ListItem.id.not_in(leave_out))
        .order_by(ListItem.created_at.desc(), ListItem.id)
    ):
        items[item.list_id].append(item)
    return [
        ListWithItems(
            id=one.id, name=one.name, kind=one.kind, icon=one.icon, currency=currency,
            items=items[one.id],
        )
        for one in lists
    ]


async def list_lists(
    session: AsyncSession, member: HouseholdMember, leave_out: Collection[UUID] = ()
) -> list[ListWithItems]:
    lists = await session.scalars(
        select(MemberList)
        .where(MemberList.member_id == member.id)
        .order_by(MemberList.position, MemberList.id)
    )
    return await _with_items(session, member, list(lists), leave_out)


async def _own_list(session: AsyncSession, member: HouseholdMember, list_id: UUID) -> MemberList:
    """Locked, so two tabs adding at once cannot pass the limit."""
    found: MemberList | None = await session.scalar(
        select(MemberList)
        .where(MemberList.id == list_id, MemberList.member_id == member.id)
        .with_for_update(key_share=True)
        .execution_options(populate_existing=True)
    )
    if found is None:
        raise NotFoundError
    return found


async def create_list(
    session: AsyncSession, member: HouseholdMember, fields: dict[str, Any]
) -> ListWithItems:
    await session.execute(
        select(HouseholdMember.id)
        .where(HouseholdMember.id == member.id)
        .with_for_update(key_share=True)
    )
    count, last = (
        await session.execute(
            select(func.count(), func.coalesce(func.max(MemberList.position), -1)).where(
                MemberList.member_id == member.id
            )
        )
    ).one()
    if count >= MAX_LISTS:
        raise TooManyListsError
    created = MemberList(
        id=new_id(), household_id=member.household_id, member_id=member.id,
        position=last + 1, **fields,
    )
    session.add(created)
    await session.flush()
    return (await _with_items(session, member, [created]))[0]


async def update_list(
    session: AsyncSession, member: HouseholdMember, list_id: UUID, changes: dict[str, Any]
) -> ListWithItems:
    mine = await _own_list(session, member, list_id)
    for field, value in changes.items():
        setattr(mine, field, value)
    await session.flush()
    return (await _with_items(session, member, [mine]))[0]


async def delete_list(session: AsyncSession, member: HouseholdMember, list_id: UUID) -> None:
    deleted = await session.scalar(
        delete(MemberList)
        .where(MemberList.id == list_id, MemberList.member_id == member.id)
        .returning(MemberList.id)
    )
    if deleted is None:
        raise NotFoundError


def _check_kind(kind: str, fields: dict[str, Any]) -> None:
    if kind != "buy" and any(fields.get(name) is not None for name in _ONLY_TO_BUY):
        raise NotForThisListError
    if kind != "watch" and fields.get("status") == "doing":
        raise NotForThisListError


def _with_done_at(fields: dict[str, Any], now: datetime) -> dict[str, Any]:
    return {**fields, "done_at": now if fields["status"] == "done" else None}


async def add_items(
    session: AsyncSession, member: HouseholdMember, list_id: UUID, items: list[dict[str, Any]]
) -> list[ListItem]:
    """All of them or none."""
    mine = await _own_list(session, member, list_id)
    for fields in items:
        _check_kind(mine.kind, fields)
    saved = await session.scalar(
        select(func.count()).select_from(ListItem).where(ListItem.list_id == mine.id)
    )
    if (saved or 0) + len(items) > MAX_ITEMS:
        raise TooManyItemsError
    now = datetime.now(UTC)
    added = [
        ListItem(
            id=new_id(), list_id=mine.id, created_at=now, updated_at=now,
            **_with_done_at(fields, now),
        )
        for fields in items
    ]
    session.add_all(added)
    await session.flush()
    return added


async def _check_expense(
    session: AsyncSession, member: HouseholdMember, changes: dict[str, Any]
) -> None:
    """Only an expense the caller wrote down. The movement behind a contribution or
    a loan is the household's record, and stays there if they move."""
    found: UUID | None
    if (id := changes.get("transaction_id")) is not None:
        found = await session.scalar(
            select(Transaction.id).where(
                Transaction.id == id, Transaction.member_id == member.id,
                Transaction.kind == "expense", Transaction.source == "manual",
            )
        )
    elif (id := changes.get("card_purchase_id")) is not None:
        found = await session.scalar(
            select(CreditCardPurchase.id)
            .join(CreditCard, CreditCard.id == CreditCardPurchase.card_id)
            .where(CreditCardPurchase.id == id, CreditCard.member_id == member.id)
        )
    else:
        return
    if found is None:
        raise NotFoundError


async def update_item(
    session: AsyncSession,
    member: HouseholdMember,
    list_id: UUID,
    item_id: UUID,
    changes: dict[str, Any],
) -> ListItem:
    mine = await _own_list(session, member, list_id)
    item: ListItem | None = await session.scalar(
        select(ListItem)
        .where(ListItem.id == item_id, ListItem.list_id == mine.id)
        .execution_options(populate_existing=True)
    )
    if item is None:
        raise NotFoundError
    _check_kind(mine.kind, changes)
    await _check_expense(session, member, changes)
    if "status" in changes and changes["status"] != item.status:
        changes = _with_done_at(changes, datetime.now(UTC))
    # It was paid once: one expense takes the place of the other.
    if changes.get("transaction_id") is not None:
        changes = {**changes, "card_purchase_id": None}
    elif changes.get("card_purchase_id") is not None:
        changes = {**changes, "transaction_id": None}
    for field, value in changes.items():
        setattr(item, field, value)
    await session.flush()
    return item


async def delete_item(
    session: AsyncSession, member: HouseholdMember, list_id: UUID, item_id: UUID
) -> None:
    deleted = await session.scalar(
        delete(ListItem)
        .where(
            ListItem.id == item_id,
            ListItem.list_id.in_(
                select(MemberList.id).where(
                    MemberList.id == list_id, MemberList.member_id == member.id
                )
            ),
        )
        .returning(ListItem.id)
    )
    if deleted is None:
        raise NotFoundError
