"""Rules of recurring movements, and which rule each movement comes from.

Two new tables and two empty columns; no movement that exists changes, and those
already marked as recurring get no rule: they may have been repeated by hand. To
go back, revert the code and keep this migration. Downgrading deletes every rule;
the movements stay.

Revision ID: 0040_recurring_rules
Revises: 0039_travel_places
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ENUM

revision = "0040_recurring_rules"
down_revision = "0039_travel_places"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "recurring_rules",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "household_id", sa.UUID(),
            sa.ForeignKey("households.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column(
            "member_id", sa.UUID(),
            sa.ForeignKey("household_members.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("kind", ENUM(name="transaction_kind", create_type=False), nullable=False),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.Column("name", sa.String(120), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "payment_method", ENUM(name="transaction_payment_method", create_type=False),
            nullable=False,
        ),
        sa.Column(
            "frequency", ENUM(name="transaction_frequency", create_type=False), nullable=False
        ),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("next_on", sa.Date(), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        *(
            sa.Column(
                name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
            )
            for name in ("created_at", "updated_at")
        ),
        sa.CheckConstraint("amount_minor > 0", name="ck_recurring_rule_amount_positive"),
        sa.CheckConstraint(
            "frequency IN ('monthly', 'biweekly')", name="ck_recurring_rule_frequency"
        ),
        sa.CheckConstraint("next_on >= starts_on", name="ck_recurring_rule_dates"),
    )
    op.create_index("ix_recurring_rules_member", "recurring_rules", ["member_id"])
    op.create_index(
        "ix_recurring_rules_due", "recurring_rules", ["next_on"],
        postgresql_where=sa.text("is_active"),
    )
    op.create_table(
        "recurring_rule_categories",
        sa.Column(
            "rule_id", sa.UUID(),
            sa.ForeignKey("recurring_rules.id", ondelete="CASCADE"), primary_key=True,
        ),
        sa.Column(
            "category_id", sa.UUID(),
            sa.ForeignKey("categories.id", ondelete="RESTRICT"), primary_key=True,
        ),
        sa.Column("position", sa.SmallInteger(), nullable=False),
    )
    op.add_column("transactions", sa.Column("recurring_rule_id", sa.UUID(), nullable=True))
    op.add_column("transactions", sa.Column("recurring_on", sa.Date(), nullable=True))
    op.create_foreign_key(
        "fk_transactions_recurring_rule", "transactions", "recurring_rules",
        ["recurring_rule_id"], ["id"], ondelete="SET NULL",
    )
    op.create_unique_constraint(
        "uq_transaction_recurring_date", "transactions", ["recurring_rule_id", "recurring_on"]
    )


def downgrade() -> None:
    op.drop_constraint("uq_transaction_recurring_date", "transactions", type_="unique")
    op.drop_constraint("fk_transactions_recurring_rule", "transactions", type_="foreignkey")
    op.drop_column("transactions", "recurring_on")
    op.drop_column("transactions", "recurring_rule_id")
    op.drop_table("recurring_rule_categories")
    op.drop_table("recurring_rules")
