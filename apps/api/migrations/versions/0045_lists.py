"""Lists of things to buy, to watch or to tick off.

Two new tables; nothing that exists changes. To go back, revert the code and
keep this migration. Downgrading deletes every list.

Revision ID: 0045_lists
Revises: 0044_one_current_household
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ENUM

revision = "0045_lists"
down_revision = "0044_one_current_household"
branch_labels = None
depends_on = None


def _stamps() -> list[sa.Column]:
    return [
        sa.Column(name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False)
        for name in ("created_at", "updated_at")
    ]


def upgrade() -> None:
    op.execute("CREATE TYPE list_kind AS ENUM ('buy', 'watch', 'plain')")
    op.execute("CREATE TYPE list_item_status AS ENUM ('todo', 'doing', 'done')")
    op.execute("CREATE TYPE list_item_priority AS ENUM ('high', 'medium', 'low')")
    op.create_table(
        "lists",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "household_id", sa.UUID(),
            sa.ForeignKey("households.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column(
            "member_id", sa.UUID(),
            sa.ForeignKey("household_members.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column(
            "kind", ENUM("buy", "watch", "plain", name="list_kind", create_type=False),
            nullable=False,
        ),
        sa.Column("icon", sa.String(30), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        *_stamps(),
        sa.CheckConstraint("btrim(name) <> ''", name="ck_list_name"),
    )
    op.create_index("ix_lists_member", "lists", ["member_id", "position"])
    op.create_table(
        "list_items",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "list_id", sa.UUID(), sa.ForeignKey("lists.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("group_name", sa.String(60), nullable=True),
        sa.Column("price_minor", sa.BigInteger(), nullable=True),
        sa.Column(
            "priority", ENUM("high", "medium", "low", name="list_item_priority", create_type=False),
            nullable=True,
        ),
        sa.Column("url", sa.String(2000), nullable=True),
        sa.Column("note", sa.String(500), nullable=True),
        sa.Column(
            "status", ENUM("todo", "doing", "done", name="list_item_status", create_type=False),
            server_default="todo", nullable=False,
        ),
        sa.Column("done_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "transaction_id", sa.UUID(),
            sa.ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True,
        ),
        sa.Column(
            "card_purchase_id", sa.UUID(),
            sa.ForeignKey("credit_card_purchases.id", ondelete="SET NULL"), nullable=True,
        ),
        *_stamps(),
        sa.CheckConstraint("btrim(name) <> ''", name="ck_list_item_name"),
        sa.CheckConstraint("btrim(group_name) <> ''", name="ck_list_item_group"),
        sa.CheckConstraint("price_minor > 0", name="ck_list_item_price"),
        sa.CheckConstraint("url ~* '^https?://'", name="ck_list_item_url"),
        sa.CheckConstraint(
            "(status = 'done') = (done_at IS NOT NULL)", name="ck_list_item_done"
        ),
        sa.CheckConstraint(
            "num_nonnulls(transaction_id, card_purchase_id) <= 1", name="ck_list_item_one_expense"
        ),
    )
    op.create_index("ix_list_items_list", "list_items", ["list_id"])
    for name in ("transaction", "card_purchase"):
        op.create_index(
            f"ix_list_items_{name}", "list_items", [f"{name}_id"],
            postgresql_where=sa.text(f"{name}_id IS NOT NULL"),
        )


def downgrade() -> None:
    op.drop_table("list_items")
    op.drop_table("lists")
    for name in ("list_item_priority", "list_item_status", "list_kind"):
        op.execute(f"DROP TYPE {name}")
