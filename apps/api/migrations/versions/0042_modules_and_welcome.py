"""The modules switched off, and whether each person has seen the welcome.

Nothing is off for anyone, so every module stays on. Module names are not
checked here: one that comes later needs no migration. Whoever already uses the
app is `offered`; accounts created from now on start as `pending`.

To go back, revert the code and keep this migration; downgrading only forgets
what was switched off and who saw the welcome.

Revision ID: 0042_modules_and_welcome
Revises: 0041_credit_card_face
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision = "0042_modules_and_welcome"
down_revision = "0041_credit_card_face"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("users", "households"):
        op.add_column(
            table,
            sa.Column("disabled_modules", ARRAY(sa.Text()), nullable=False, server_default="{}"),
        )
    # The default first marks the rows there are, then serves the ones to come.
    op.add_column(
        "users",
        sa.Column("welcome", sa.String(10), nullable=False, server_default="offered"),
    )
    op.alter_column("users", "welcome", server_default="pending")
    op.create_check_constraint(
        "ck_user_welcome",
        "users",
        "welcome IN ('pending', 'offered', 'done')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_user_welcome", "users", type_="check")
    op.drop_column("users", "welcome")
    for table in ("users", "households"):
        op.drop_column(table, "disabled_modules")
