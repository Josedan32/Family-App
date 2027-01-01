from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    text,
)
from sqlalchemy.dialects.postgresql import ENUM as PgEnum
from sqlalchemy.dialects.postgresql import UUID as PgUUID
from sqlalchemy.orm import Mapped, mapped_column

from family_api.db.base import Base, TimestampMixin

list_kind = PgEnum("buy", "watch", "plain", name="list_kind", create_type=False)
list_item_status = PgEnum("todo", "doing", "done", name="list_item_status", create_type=False)
list_item_priority = PgEnum(
    "high", "medium", "low", name="list_item_priority", create_type=False
)


class MemberList(Base, TimestampMixin):
    """Things a member wants to buy, to watch or just to tick off."""

    __tablename__ = "lists"
    __table_args__ = (
        CheckConstraint("btrim(name) <> ''", name="ck_list_name"),
        Index("ix_lists_member", "member_id", "position"),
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
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    kind: Mapped[str] = mapped_column(list_kind, nullable=False)
    icon: Mapped[str] = mapped_column(String(30), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)


class ListItem(Base, TimestampMixin):
    """One thing of a list. Whose it is, and in which household, its list says."""

    __tablename__ = "list_items"
    __table_args__ = (
        CheckConstraint("btrim(name) <> ''", name="ck_list_item_name"),
        CheckConstraint("btrim(group_name) <> ''", name="ck_list_item_group"),
        CheckConstraint("price_minor > 0", name="ck_list_item_price"),
        CheckConstraint("url ~* '^https?://'", name="ck_list_item_url"),
        CheckConstraint("(status = 'done') = (done_at IS NOT NULL)", name="ck_list_item_done"),
        CheckConstraint(
            "num_nonnulls(transaction_id, card_purchase_id) <= 1", name="ck_list_item_one_expense"
        ),
        Index("ix_list_items_list", "list_id"),
        # Deleting a movement looks for the things that point at it.
        Index(
            "ix_list_items_transaction", "transaction_id",
            postgresql_where=text("transaction_id IS NOT NULL"),
        ),
        Index(
            "ix_list_items_card_purchase", "card_purchase_id",
            postgresql_where=text("card_purchase_id IS NOT NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), primary_key=True)
    list_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("lists.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    group_name: Mapped[str | None] = mapped_column(String(60))
    price_minor: Mapped[int | None] = mapped_column(BigInteger)
    priority: Mapped[str | None] = mapped_column(list_item_priority)
    url: Mapped[str | None] = mapped_column(String(2000))
    note: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(list_item_status, nullable=False, server_default="todo")
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    transaction_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL")
    )
    card_purchase_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("credit_card_purchases.id", ondelete="SET NULL")
    )
