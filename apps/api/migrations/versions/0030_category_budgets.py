"""Monthly spending limits per category, for the personal hub.

One row per member and category. How much was spent is never stored: it is
derived from the ledger and the card purchases on every read.

Revision ID: 0030_category_budgets
Revises: 0029_personal_hub_access
"""

import sqlalchemy as sa
from alembic import op

revision = "0030_category_budgets"
down_revision = "0029_personal_hub_access"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "category_budgets",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("household_id", sa.UUID(), nullable=False),
        sa.Column("member_id", sa.UUID(), nullable=False),
        sa.Column("category_id", sa.UUID(), nullable=False),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.CheckConstraint("amount_minor > 0", name="ck_category_budget_positive"),
        sa.ForeignKeyConstraint(["household_id"], ["households.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["member_id"], ["household_members.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["category_id"], ["categories.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("member_id", "category_id", name="uq_category_budget"),
    )


def downgrade() -> None:
    op.drop_table("category_budgets")
