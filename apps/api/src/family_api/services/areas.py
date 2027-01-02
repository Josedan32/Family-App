"""The areas of a member's life. Always the caller's own.

Notes use them today. They belong to no module, so another one can too.
"""

from typing import Any
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.areas import Area
from family_api.db.models.household import HouseholdMember
from family_api.db.models.notes import Note
from family_api.errors import DomainError, NotFoundError
from family_api.ids import new_id

MAX_AREAS = 50


class TooManyAreasError(DomainError):
    type_slug = "too_many_areas"
    status = 422
    title = "Llegaste al máximo de 50 áreas"


async def lock_member(session: AsyncSession, member: HouseholdMember) -> None:
    """So two tabs saving at once cannot pass a limit."""
    await session.execute(
        select(HouseholdMember.id)
        .where(HouseholdMember.id == member.id)
        .with_for_update(key_share=True)
    )


async def list_areas(session: AsyncSession, member: HouseholdMember) -> list[Area]:
    return list(await session.scalars(
        select(Area).where(Area.member_id == member.id).order_by(Area.position, Area.id)
    ))


async def create_area(
    session: AsyncSession, member: HouseholdMember, fields: dict[str, Any]
) -> Area:
    await lock_member(session, member)
    count, last = (
        await session.execute(
            select(func.count(), func.coalesce(func.max(Area.position), -1)).where(
                Area.member_id == member.id
            )
        )
    ).one()
    if count >= MAX_AREAS:
        raise TooManyAreasError
    created = Area(
        id=new_id(), household_id=member.household_id, member_id=member.id,
        position=last + 1, **fields,
    )
    session.add(created)
    await session.flush()
    return created


async def _own_area(session: AsyncSession, member: HouseholdMember, area_id: UUID) -> Area:
    found: Area | None = await session.scalar(
        select(Area)
        .where(Area.id == area_id, Area.member_id == member.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if found is None:
        raise NotFoundError
    return found


async def check_area(session: AsyncSession, member: HouseholdMember, area_id: UUID) -> None:
    """Theirs, and held in place until what goes into it is saved."""
    found = await session.scalar(
        select(Area.id)
        .where(Area.id == area_id, Area.member_id == member.id)
        .with_for_update(read=True, key_share=True)
    )
    if found is None:
        raise NotFoundError


async def update_area(
    session: AsyncSession, member: HouseholdMember, area_id: UUID, changes: dict[str, Any]
) -> Area:
    mine = await _own_area(session, member, area_id)
    for field, value in changes.items():
        setattr(mine, field, value)
    await session.flush()
    return mine


async def delete_area(session: AsyncSession, member: HouseholdMember, area_id: UUID) -> None:
    """Its pages stay, in no area and one inside another as they were, after what was there."""
    await lock_member(session, member)
    mine = await _own_area(session, member, area_id)
    last = await session.scalar(
        select(func.max(Note.position)).where(
            Note.member_id == member.id, Note.area_id.is_(None), Note.parent_id.is_(None)
        )
    )
    at_the_top = Note.area_id == mine.id, Note.parent_id.is_(None)
    for which, values in (
        (at_the_top, {"position": Note.position + (-1 if last is None else last) + 1}),
        ((Note.area_id == mine.id,), {"area_id": None}),
    ):
        await session.execute(
            update(Note).where(*which).values(**values)
            .execution_options(synchronize_session=False)
        )
    await session.delete(mine)
    await session.flush()
