"""The owner-only personal hub. Every route here must declare `HubMember`."""

from fastapi import APIRouter

from family_api.schemas.personal_hub import HubAccessResponse
from family_api.security.hub import HubMember

router = APIRouter(prefix="/me/hub", tags=["personal-hub"])


@router.get("/access")
async def hub_access(_: HubMember) -> HubAccessResponse:
    return HubAccessResponse(enabled=True)
