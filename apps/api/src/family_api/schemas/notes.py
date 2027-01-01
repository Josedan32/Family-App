from datetime import datetime
from typing import Annotated, Self
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, StringConstraints, model_validator

from family_api.schemas.names import PRINTABLE

NoteTitle = Annotated[str, StringConstraints(max_length=200, pattern=PRINTABLE)]
NoteBody = Annotated[str, StringConstraints(max_length=100_000, pattern=PRINTABLE)]
GroupName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=60, pattern=PRINTABLE),
]


class CreateNoteRequest(BaseModel):
    """With an `id` of its own, sending it again creates nothing."""

    id: UUID | None = None
    title: NoteTitle = ""
    body: NoteBody = ""
    area_id: UUID | None = None
    group_name: GroupName | None = None
    pinned: bool = False


class UpdateNoteRequest(BaseModel):
    """Only the fields sent change. Writing says which version the screen had."""

    title: NoteTitle | None = None
    body: NoteBody | None = None
    edited_at: AwareDatetime | None = None
    area_id: UUID | None = None
    group_name: GroupName | None = None
    pinned: bool | None = None

    @model_validator(mode="after")
    def _makes_sense(self) -> Self:
        sent = self.model_fields_set
        for name in ("title", "body", "pinned"):
            if name in sent and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        if sent & {"title", "body"} and self.edited_at is None:
            raise ValueError("writing needs the edited_at the screen had")
        return self


class NoteSummaryResponse(BaseModel):
    """A note in a list: a piece of its text, never all of it."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    excerpt: str
    area_id: UUID | None
    group_name: str | None
    pinned: bool
    edited_at: datetime


class NoteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    body: str
    area_id: UUID | None
    group_name: str | None
    pinned: bool
    edited_at: datetime
