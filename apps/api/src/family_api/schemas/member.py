from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


class MemberResponse(BaseModel):
    id: UUID
    display_name: str
    photo_url: str | None
    relationship: str | None
    role: str
    status: str
    age: int | None


class UpdateMemberRequest(BaseModel):
    role: Literal["admin", "adult", "teen", "guest"] | None = None
    relationship: str | None = Field(default=None, max_length=60)
