from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PgUUID
from sqlalchemy.orm import Mapped, mapped_column

from family_api.db.base import Base, TimestampMixin


class Note(Base, TimestampMixin):
    """A page of Notas. It can hold other pages."""

    __tablename__ = "notes"
    __table_args__ = (
        CheckConstraint("parent_id <> id", name="ck_note_parent"),
        CheckConstraint("content @> '{\"type\": \"doc\"}'", name="ck_note_content"),
        Index("ix_notes_member", "member_id", "position"),
        # Deleting an area, or a page for good, looks for what is in it.
        Index("ix_notes_area", "area_id"),
        Index("ix_notes_parent", "parent_id"),
    )

    id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), primary_key=True)
    household_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("households.id", ondelete="CASCADE"), nullable=False
    )
    member_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True),
        ForeignKey("household_members.id", ondelete="CASCADE"),
        nullable=False,
    )
    # Always the one of the page at the top of its branch.
    area_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("areas.id", ondelete="SET NULL")
    )
    parent_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("notes.id", ondelete="CASCADE")
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False, server_default="")
    icon: Mapped[str | None] = mapped_column(String(30))
    # A document of `note_document`, and what it says, for the search.
    content: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    content_text: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    pinned: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    # In the trash since then. What went in one action has the same moment.
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Of the title, the icon or the content. Moving or pinning a page is not editing it.
    edited_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
