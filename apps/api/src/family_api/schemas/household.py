from uuid import UUID

from pydantic import BaseModel, Field

from family_api.schemas.member import MemberResponse
from family_api.schemas.names import HouseholdName


class CreateHouseholdRequest(BaseModel):
    name: HouseholdName
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    timezone: str | None = None


class HouseholdResponse(BaseModel):
    id: UUID
    name: str
    currency: str
    timezone: str
    my_role: str


class HouseholdDetailResponse(HouseholdResponse):
    my_member_id: UUID
    members: list[MemberResponse]


class UpdateHouseholdRequest(BaseModel):
    """Currency is deliberately absent: it is immutable after creation."""

    name: HouseholdName | None = None
    timezone: str | None = None
