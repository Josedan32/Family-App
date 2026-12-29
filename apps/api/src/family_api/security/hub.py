from typing import Annotated

from fastapi import Depends

from family_api.db.models.household import HouseholdMember
from family_api.db.models.user import User
from family_api.errors import NotFoundError
from family_api.security.deps import current_user
from family_api.services.members import current_member


async def hub_access(user: Annotated[User, Depends(current_user)]) -> None:
    """404, not 403: to everyone else the hub does not exist."""
    if not user.personal_hub_enabled:
        raise NotFoundError


async def hub_member(
    _: Annotated[None, Depends(hub_access)],
    member: Annotated[HouseholdMember, Depends(current_member)],
) -> HouseholdMember:
    return member


HubMember = Annotated[HouseholdMember, Depends(hub_member)]
