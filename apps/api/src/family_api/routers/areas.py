"""The areas of a member's life, inside the personal hub: only the caller's own.

Every route here must declare `HubMember` (docs/visibility-rules.md §5.5).
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.session import get_session
from family_api.schemas.areas import AreaResponse, CreateAreaRequest, UpdateAreaRequest
from family_api.security.hub import HubMember
from family_api.services import areas as areas_service

router = APIRouter(prefix="/me/hub/areas", tags=["areas"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]


@router.get("")
async def list_areas(member: HubMember, session: SessionDep) -> list[AreaResponse]:
    areas = await areas_service.list_areas(session, member)
    return [AreaResponse.model_validate(area) for area in areas]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_area(
    body: CreateAreaRequest, member: HubMember, session: SessionDep
) -> AreaResponse:
    created = await areas_service.create_area(session, member, body.model_dump())
    response = AreaResponse.model_validate(created)
    await session.commit()
    return response


@router.patch("/{area_id}")
async def update_area(
    area_id: UUID, body: UpdateAreaRequest, member: HubMember, session: SessionDep
) -> AreaResponse:
    changes = body.model_dump(exclude_unset=True)
    updated = await areas_service.update_area(session, member, area_id, changes)
    response = AreaResponse.model_validate(updated)
    await session.commit()
    return response


@router.delete("/{area_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_area(area_id: UUID, member: HubMember, session: SessionDep) -> None:
    await areas_service.delete_area(session, member, area_id)
    await session.commit()
