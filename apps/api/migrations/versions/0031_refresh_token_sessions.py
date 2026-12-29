"""Group refresh tokens by session.

Adds `refresh_tokens.session_id`, shared by every token descended from one
login, and `rotated_at`, the moment a token was first exchanged. Both are empty
on existing rows: those tokens keep working and join a session of their own the
first time they are renewed.

Revision ID: 0031_refresh_token_sessions
Revises: 0030_category_budgets
"""

import sqlalchemy as sa
from alembic import op

revision = "0031_refresh_token_sessions"
down_revision = "0030_category_budgets"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("refresh_tokens", sa.Column("session_id", sa.UUID(), nullable=True))
    op.add_column(
        "refresh_tokens", sa.Column("rotated_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("refresh_tokens", "rotated_at")
    op.drop_column("refresh_tokens", "session_id")
