from datetime import datetime
from typing import Annotated, Any, Self
from uuid import UUID

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from family_api import note_document
from family_api.schemas.names import PRINTABLE


def _icon(value: str) -> str:
    if not note_document.is_icon(value):
        raise ValueError("an icon is a key or an emoji")
    return value


NoteTitle = Annotated[str, StringConstraints(max_length=200, pattern=PRINTABLE)]
NoteIcon = Annotated[str, AfterValidator(_icon)]
# Checked in the service: an error of this schema would bring all of it back.
NoteContent = dict[str, Any]


class CreateNoteRequest(BaseModel):
    """With an `id` of its own, sending it again creates nothing."""

    id: UUID | None = None
    title: NoteTitle = ""
    icon: NoteIcon | None = None
    content: NoteContent = Field(default_factory=note_document.empty)
    # Inside another page, the area is the one of that page.
    area_id: UUID | None = None
    parent_id: UUID | None = None
    pinned: bool = False
    # False when the screen writes the block of this page in its parent.
    block_in_parent: bool = True


class UpdateNoteRequest(BaseModel):
    """Only the fields sent change. Writing says which version the screen had."""

    title: NoteTitle | None = None
    icon: NoteIcon | None = None
    content: NoteContent | None = None
    edited_at: AwareDatetime | None = None
    pinned: bool | None = None

    @model_validator(mode="after")
    def _makes_sense(self) -> Self:
        sent = self.model_fields_set
        for name in ("title", "content", "pinned"):
            if name in sent and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        if sent & {"title", "icon", "content"} and self.edited_at is None:
            raise ValueError("writing needs the edited_at the screen had")
        return self


class MoveNoteRequest(BaseModel):
    """Inside another page, or at the top of an area. Without a position, it goes last."""

    parent_id: UUID | None = None
    area_id: UUID | None = None
    position: Annotated[int, Field(ge=0, le=10_000)] | None = None


class DuplicateNoteRequest(BaseModel):
    id: UUID


class NoteSummaryResponse(BaseModel):
    """A page in the tree: a piece of its text, never all of it."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    icon: str | None
    excerpt: str
    parent_id: UUID | None
    area_id: UUID | None
    position: int
    pinned: bool
    edited_at: datetime


class NoteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    icon: str | None
    content: dict[str, Any]
    parent_id: UUID | None
    area_id: UUID | None
    position: int
    pinned: bool
    edited_at: datetime


class NoteTreeChangeResponse(BaseModel):
    """The page, and the ones whose text changed with it."""

    model_config = ConfigDict(from_attributes=True)

    note: NoteResponse | None
    parents: list[NoteResponse]


class TrashedNoteResponse(BaseModel):
    """What was deleted in one action, by the page on top of it."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    icon: str | None
    deleted_at: datetime
    pages_inside: int
