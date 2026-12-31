from datetime import date
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PgUUID
from sqlalchemy.orm import Mapped, mapped_column

from family_api.db.base import Base, TimestampMixin
from family_api.db.models.transaction import (
    transaction_frequency,
    transaction_kind,
    transaction_payment_method,
)


class RecurringRule(Base, TimestampMixin):
    """What to record again, and when. Private to its member.

    `next_on` is the first date still without a movement. It is stored, not
    derived from the movements: one that was deleted must not come back.
    """

    __tablename__ = "recurring_rules"
    __table_args__ = (
        CheckConstraint("amount_minor > 0", name="ck_recurring_rule_amount_positive"),
        CheckConstraint(
            "frequency IN ('monthly', 'biweekly')", name="ck_recurring_rule_frequency"
        ),
        CheckConstraint("next_on >= starts_on", name="ck_recurring_rule_dates"),
        Index("ix_recurring_rules_member", "member_id"),
        Index("ix_recurring_rules_due", "next_on", postgresql_where=text("is_active")),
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
    kind: Mapped[str] = mapped_column(transaction_kind, nullable=False)
    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    payment_method: Mapped[str] = mapped_column(transaction_payment_method, nullable=False)
    frequency: Mapped[str] = mapped_column(transaction_frequency, nullable=False)
    # Its day of the month is the one that repeats.
    starts_on: Mapped[date] = mapped_column(Date, nullable=False)
    next_on: Mapped[date] = mapped_column(Date, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")


class RecurringRuleCategory(Base):
    """`position` 0 is the primary category, as in `transactions.category_id`."""

    __tablename__ = "recurring_rule_categories"

    rule_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True),
        ForeignKey("recurring_rules.id", ondelete="CASCADE"),
        primary_key=True,
    )
    category_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("categories.id", ondelete="RESTRICT"), primary_key=True
    )
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
