from typing import Literal

from pydantic import BaseModel, Field

from family_api.schemas.invite import JoinBlocker

# `left`: they were removed from it. `closes`: nobody is left, but someone who
# was there may still have things of theirs in it.
HouseholdFate = Literal["none", "left", "stays", "closes", "deleted"]


class DeletionPreviewResponse(BaseModel):
    """Counts only, and only of the caller's own records."""

    household_name: str | None = None
    household: HouseholdFate = "none"
    deletes: dict[str, int] = {}
    blocked_by: JoinBlocker | None = None


class DeleteAccountRequest(BaseModel):
    password: str = Field(max_length=256)
