"""Travel, inside the personal hub: only the caller's own data.

Every route here must declare `HubMember` (docs/visibility-rules.md §5.5).
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.session import get_session
from family_api.schemas.travel import CreatePlaceRequest, PlaceResponse, UpdatePlaceRequest
from family_api.security.hub import HubMember
from family_api.services import travel as travel_service

router = APIRouter(prefix="/me/hub/travel", tags=["travel"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]


@router.get("/places")
async def list_places(member: HubMember, session: SessionDep) -> list[PlaceResponse]:
    places = await travel_service.list_places(session, member)
    return [PlaceResponse.model_validate(place) for place in places]


@router.post("/places", status_code=status.HTTP_201_CREATED)
async def add_place(
    body: CreatePlaceRequest, member: HubMember, session: SessionDep
) -> PlaceResponse:
    place = await travel_service.add_place(session, member, body.model_dump())
    response = PlaceResponse.model_validate(place)
    await session.commit()
    return response


@router.patch("/places/{place_id}")
async def update_place(
    place_id: UUID, body: UpdatePlaceRequest, member: HubMember, session: SessionDep
) -> PlaceResponse:
    changes = body.model_dump(exclude_unset=True)
    place = await travel_service.update_place(session, member, place_id, changes)
    response = PlaceResponse.model_validate(place)
    await session.commit()
    return response


@router.delete("/places/{place_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_place(place_id: UUID, member: HubMember, session: SessionDep) -> None:
    await travel_service.delete_place(session, member, place_id)
    await session.commit()
