from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID as PgUUID
from sqlalchemy.orm import Mapped, mapped_column

from family_api.db.base import Base


class NoticeLog(Base):
    """What was emailed and what was dismissed.

    Not the notices: those are derived on every read, so one disappears the
    moment it is paid.
    """

    __tablename__ = "notice_log"
    __table_args__ = (
        UniqueConstraint("member_id", "notice_key", "stage", name="uq_notice_log"),
        CheckConstraint(
            "stage IN ('soon', 'tomorrow', 'overdue', 'exceeded', 'dismissed')",
            name="ck_notice_log_stage",
        ),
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
    notice_key: Mapped[str] = mapped_column(String(120), nullable=False)
    stage: Mapped[str] = mapped_column(String(10), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
