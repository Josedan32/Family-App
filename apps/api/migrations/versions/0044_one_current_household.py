"""One household at a time, instead of one for good.

An account keeps the membership of each household it left, inactive, so that
household's history still says who did what. No row changes. To go back, revert
the code and keep this migration. Downgrading fails once someone has moved: the
old rule cannot hold their two memberships.

Revision ID: 0044_one_current_household
Revises: 0043_monthly_plan
"""

import sqlalchemy as sa
from alembic import op

revision = "0044_one_current_household"
down_revision = "0043_monthly_plan"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index(
        "uq_member_user_current", "household_members", ["user_id"],
        unique=True, postgresql_where=sa.text("status <> 'inactive'"),
    )
    op.drop_constraint("uq_member_user", "household_members", type_="unique")


def downgrade() -> None:
    op.create_unique_constraint("uq_member_user", "household_members", ["user_id"])
    op.drop_index("uq_member_user_current", "household_members")
