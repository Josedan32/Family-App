"""What a member plans to do with their money each month. Private to them.

Nothing here says what was paid or how much is left: both are derived from the
movements on every read. A month is stored as its first day.
"""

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
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.dialects.postgresql import UUID as PgUUID
from sqlalchemy.orm import Mapped, declared_attr, mapped_column

from family_api.db.base import Base, TimestampMixin


class _Owned:
    id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), primary_key=True)

    @declared_attr
    def household_id(cls) -> Mapped[UUID]:
        return mapped_column(
            PgUUID(as_uuid=True), ForeignKey("households.id", ondelete="CASCADE"), nullable=False
        )

    @declared_attr
    def member_id(cls) -> Mapped[UUID]:
        return mapped_column(
            PgUUID(as_uuid=True),
            ForeignKey("household_members.id", ondelete="CASCADE"),
            nullable=False,
        )


class PlanSection(_Owned, Base, TimestampMixin):
    __tablename__ = "plan_sections"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('income', 'bill', 'debt', 'spend', 'save')", name="ck_plan_section_kind"
        ),
        Index("ix_plan_sections_member", "member_id"),
    )

    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    name: Mapped[str] = mapped_column(String(40), nullable=False)
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)


class Subcategory(_Owned, Base, TimestampMixin):
    """The member's own split of a category, which belongs to the household."""

    __tablename__ = "subcategories"
    __table_args__ = (
        UniqueConstraint("member_id", "category_id", "name", name="uq_subcategory"),
    )

    category_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("categories.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(40), nullable=False)


class PlanLine(_Owned, Base, TimestampMixin):
    """One thing to do with the money, in every month from `starts_month` to
    `ends_month`. Changing it from a month on closes this row and starts another,
    so the months before keep what they said."""

    __tablename__ = "plan_lines"
    __table_args__ = (
        CheckConstraint("amount_minor > 0", name="ck_plan_line_amount_positive"),
        CheckConstraint("due_day BETWEEN 1 AND 31", name="ck_plan_line_due_day"),
        CheckConstraint(
            "extract(day FROM starts_month) = 1 AND extract(day FROM ends_month) = 1",
            name="ck_plan_line_whole_months",
        ),
        CheckConstraint("ends_month >= starts_month", name="ck_plan_line_range"),
        CheckConstraint(
            "cardinality(months) > 0 AND months <@ '{1,2,3,4,5,6,7,8,9,10,11,12}'::smallint[]",
            name="ck_plan_line_months",
        ),
        Index("ix_plan_lines_member", "member_id"),
        Index("ix_plan_lines_section", "section_id"),
    )

    section_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("plan_sections.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    due_day: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    starts_month: Mapped[date] = mapped_column(Date, nullable=False)
    ends_month: Mapped[date | None] = mapped_column(Date, nullable=True)
    # Only these months of the year, 1 to 12. Empty means all of them.
    months: Mapped[list[int] | None] = mapped_column(ARRAY(SmallInteger), nullable=True)
    category_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("categories.id", ondelete="RESTRICT"), nullable=True
    )
    subcategory_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("subcategories.id", ondelete="SET NULL"), nullable=True
    )
    goal_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("savings_goals.id", ondelete="SET NULL"), nullable=True
    )
    # Income that arrives at the end of a month to live the next one.
    counts_next_month: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )
    # Money set aside that will never be recorded as movements.
    is_reserved: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)


class PlanLinked:
    """Where a movement sits in the plan. Private: never in a response to
    another member, whatever the owner shares."""

    @declared_attr
    def plan_line_id(cls) -> Mapped[UUID | None]:
        return mapped_column(
            PgUUID(as_uuid=True), ForeignKey("plan_lines.id", ondelete="SET NULL"), nullable=True
        )

    # Empty means the month of its own date.
    @declared_attr
    def plan_month(cls) -> Mapped[date | None]:
        return mapped_column(Date, nullable=True)

    @declared_attr
    def subcategory_id(cls) -> Mapped[UUID | None]:
        return mapped_column(
            PgUUID(as_uuid=True),
            ForeignKey("subcategories.id", ondelete="SET NULL"),
            nullable=True,
        )
