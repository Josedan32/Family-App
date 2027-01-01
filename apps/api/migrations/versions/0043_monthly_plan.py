"""The monthly plan: its sections and lines, and each member's subcategories.

Three new tables, and three empty columns on movements and card purchases that
say which line of the plan they belong to. Nothing that exists changes. To go
back, revert the code and keep this migration. Downgrading deletes every plan
and subcategory; the movements stay.

Revision ID: 0043_monthly_plan
Revises: 0042_modules_and_welcome
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision = "0043_monthly_plan"
down_revision = "0042_modules_and_welcome"
branch_labels = None
depends_on = None

LINKED = {"transactions": "transaction", "credit_card_purchases": "ccp"}


def _owned() -> list[sa.Column]:
    return [
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "household_id", sa.UUID(),
            sa.ForeignKey("households.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column(
            "member_id", sa.UUID(),
            sa.ForeignKey("household_members.id", ondelete="CASCADE"), nullable=False,
        ),
    ]


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column(
            name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        )
        for name in ("created_at", "updated_at")
    ]


def upgrade() -> None:
    op.create_table(
        "plan_sections",
        *_owned(),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        *_timestamps(),
        sa.CheckConstraint(
            "kind IN ('income', 'bill', 'debt', 'spend', 'save')", name="ck_plan_section_kind"
        ),
    )
    op.create_index("ix_plan_sections_member", "plan_sections", ["member_id"])
    op.create_table(
        "subcategories",
        *_owned(),
        sa.Column(
            "category_id", sa.UUID(),
            sa.ForeignKey("categories.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("name", sa.String(40), nullable=False),
        *_timestamps(),
        sa.UniqueConstraint("member_id", "category_id", "name", name="uq_subcategory"),
    )
    op.create_table(
        "plan_lines",
        *_owned(),
        sa.Column(
            "section_id", sa.UUID(),
            sa.ForeignKey("plan_sections.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.Column("due_day", sa.SmallInteger(), nullable=True),
        sa.Column("starts_month", sa.Date(), nullable=False),
        sa.Column("ends_month", sa.Date(), nullable=True),
        sa.Column("months", ARRAY(sa.SmallInteger()), nullable=True),
        sa.Column(
            "category_id", sa.UUID(),
            sa.ForeignKey("categories.id", ondelete="RESTRICT"), nullable=True,
        ),
        sa.Column(
            "subcategory_id", sa.UUID(),
            sa.ForeignKey("subcategories.id", ondelete="SET NULL"), nullable=True,
        ),
        sa.Column(
            "goal_id", sa.UUID(),
            sa.ForeignKey("savings_goals.id", ondelete="SET NULL"), nullable=True,
        ),
        sa.Column("counts_next_month", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("is_reserved", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        *_timestamps(),
        sa.CheckConstraint("amount_minor > 0", name="ck_plan_line_amount_positive"),
        sa.CheckConstraint("due_day BETWEEN 1 AND 31", name="ck_plan_line_due_day"),
        sa.CheckConstraint(
            "extract(day FROM starts_month) = 1 AND extract(day FROM ends_month) = 1",
            name="ck_plan_line_whole_months",
        ),
        sa.CheckConstraint("ends_month >= starts_month", name="ck_plan_line_range"),
        sa.CheckConstraint(
            "cardinality(months) > 0 AND months <@ '{1,2,3,4,5,6,7,8,9,10,11,12}'::smallint[]",
            name="ck_plan_line_months",
        ),
    )
    op.create_index("ix_plan_lines_member", "plan_lines", ["member_id"])
    op.create_index("ix_plan_lines_section", "plan_lines", ["section_id"])
    for table, short in LINKED.items():
        for column, target in (
            ("plan_line_id", "plan_lines"), ("subcategory_id", "subcategories"),
        ):
            op.add_column(table, sa.Column(column, sa.UUID(), nullable=True))
            op.create_foreign_key(
                f"fk_{short}_{column}", table, target, [column], ["id"], ondelete="SET NULL"
            )
        op.add_column(table, sa.Column("plan_month", sa.Date(), nullable=True))
        op.create_check_constraint(
            f"ck_{short}_plan_month", table, "extract(day FROM plan_month) = 1"
        )


def downgrade() -> None:
    for table, short in LINKED.items():
        op.drop_constraint(f"ck_{short}_plan_month", table, type_="check")
        op.drop_column(table, "plan_month")
        for column in ("plan_line_id", "subcategory_id"):
            op.drop_constraint(f"fk_{short}_{column}", table, type_="foreignkey")
            op.drop_column(table, column)
    op.drop_table("plan_lines")
    op.drop_table("subcategories")
    op.drop_table("plan_sections")
