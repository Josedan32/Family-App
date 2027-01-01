"""Lists, inside the personal hub: only the caller's own data.

Every route here must declare `HubMember` (docs/visibility-rules.md §5.5).
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.session import get_session
from family_api.schemas.lists import (
    AddItemsRequest,
    CreateListRequest,
    ItemResponse,
    ListResponse,
    UpdateItemRequest,
    UpdateListRequest,
)
from family_api.security.hub import HubMember
from family_api.services import lists as lists_service

router = APIRouter(prefix="/me/hub/lists", tags=["lists"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]


@router.get("")
async def list_lists(
    member: HubMember,
    session: SessionDep,
    leave_out: Annotated[list[UUID], Query(alias="except", max_length=100)] = [],  # noqa: B006
) -> list[ListResponse]:
    """`except` leaves things out of the lists and of their totals: the screen shows
    them gone while deleting them can still be undone."""
    lists = await lists_service.list_lists(session, member, leave_out)
    return [ListResponse.model_validate(one) for one in lists]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_list(
    body: CreateListRequest, member: HubMember, session: SessionDep
) -> ListResponse:
    created = await lists_service.create_list(session, member, body.model_dump())
    response = ListResponse.model_validate(created)
    await session.commit()
    return response


@router.patch("/{list_id}")
async def update_list(
    list_id: UUID, body: UpdateListRequest, member: HubMember, session: SessionDep
) -> ListResponse:
    changes = body.model_dump(exclude_unset=True)
    updated = await lists_service.update_list(session, member, list_id, changes)
    response = ListResponse.model_validate(updated)
    await session.commit()
    return response


@router.delete("/{list_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_list(list_id: UUID, member: HubMember, session: SessionDep) -> None:
    await lists_service.delete_list(session, member, list_id)
    await session.commit()


@router.post("/{list_id}/items", status_code=status.HTTP_201_CREATED)
async def add_items(
    list_id: UUID, body: AddItemsRequest, member: HubMember, session: SessionDep
) -> list[ItemResponse]:
    items = [item.model_dump() for item in body.items]
    added = await lists_service.add_items(session, member, list_id, items)
    response = [ItemResponse.model_validate(item) for item in added]
    await session.commit()
    return response


@router.patch("/{list_id}/items/{item_id}")
async def update_item(
    list_id: UUID, item_id: UUID, body: UpdateItemRequest, member: HubMember, session: SessionDep
) -> ItemResponse:
    changes = body.model_dump(exclude_unset=True)
    item = await lists_service.update_item(session, member, list_id, item_id, changes)
    response = ItemResponse.model_validate(item)
    await session.commit()
    return response


@router.delete("/{list_id}/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_item(
    list_id: UUID, item_id: UUID, member: HubMember, session: SessionDep
) -> None:
    await lists_service.delete_item(session, member, list_id, item_id)
    await session.commit()
