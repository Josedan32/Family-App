from datetime import datetime
from uuid import UUID

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, String, Text, func
from sqlalchemy.dialects.postgresql import UUID as PgUUID
from sqlalchemy.orm import Mapped, mapped_column

from family_api.db.base import Base, TimestampMixin


class Note(Base, TimestampMixin):
    """What a member wrote down, in Markdown."""

    __tablename__ = "notes"
    __table_args__ = (
        CheckConstraint("btrim(title) <> '' OR btrim(body) <> ''", name="ck_note_not_empty"),
        CheckConstraint("char_length(body) <= 100000", name="ck_note_body"),
        CheckConstraint("btrim(group_name) <> ''", name="ck_note_group"),
        Index("ix_notes_member", "member_id", "edited_at"),
        # Deleting an area looks for what is in it.
        Index("ix_notes_area", "area_id"),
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
    area_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("areas.id", ondelete="SET NULL")
    )
    group_name: Mapped[str | None] = mapped_column(String(60))
    title: Mapped[str] = mapped_column(String(200), nullable=False, server_default="")
    body: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    pinned: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    # Of the title or the text. Moving or pinning a note is not editing it.
    edited_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
