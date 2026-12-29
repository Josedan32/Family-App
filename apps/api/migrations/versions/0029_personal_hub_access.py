"""Owner-only access to the personal hub.

Adds `users.personal_hub_enabled`, off for everyone. It is switched on for one
person with `scripts/personal_hub.py`; no endpoint writes it.

Revision ID: 0029_personal_hub_access
Revises: 0028_drop_credit_card_debt_type
"""

import sqlalchemy as sa
from alembic import op

revision = "0029_personal_hub_access"
down_revision = "0028_drop_credit_card_debt_type"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "personal_hub_enabled", sa.Boolean(), server_default="false", nullable=False
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "personal_hub_enabled")
