from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


class CreateInviteRequest(BaseModel):
    role_granted: Literal["admin", "adult", "teen", "guest"]
    expires_in_days: int = Field(default=7, ge=1, le=90)
    max_uses: int = Field(default=1, ge=1, le=20)


class InviteResponse(BaseModel):
    id: UUID
    code: str
    role_granted: str
    expires_at: datetime
    max_uses: int
    uses: int
    revoked_at: datetime | None


class JoinHouseholdRequest(BaseModel):
    code: str = Field(min_length=8, max_length=8)
    # Leaves the household they are in and takes what is theirs along.
    move: bool = False


class PreviewJoinRequest(BaseModel):
    code: str = Field(min_length=8, max_length=8)


class JoinBlocker(BaseModel):
    """The error joining would answer."""

    type: str
    title: str


class JoinPreviewResponse(BaseModel):
    """Counts only, and only of the caller's own records."""

    household_name: str
    moves: bool = False
    # False for someone already removed: there is nothing left to leave.
    closes_current: bool = False
    current_household_name: str | None = None
    goes: dict[str, int] = {}
    stays: dict[str, int] = {}
    # Created in the new household, where everyone sees their names.
    new_categories: list[str] = []
    blocked_by: JoinBlocker | None = None
