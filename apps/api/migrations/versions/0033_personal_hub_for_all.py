"""Open the personal hub to everyone.

`users.personal_hub_enabled` now defaults to true, and every existing user
gets it, whatever their role. The column stays: `scripts/personal_hub.py`
still closes the hub for one person.

Going back restores the old default and leaves the users as they are, because
nothing records who had access before. It does not close the hub to anyone.

Revision ID: 0033_personal_hub_for_all
Revises: 0032_card_counts_on
"""

from alembic import op

revision = "0033_personal_hub_for_all"
down_revision = "0032_card_counts_on"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("users", "personal_hub_enabled", server_default="true")
    op.execute("UPDATE users SET personal_hub_enabled = true WHERE NOT personal_hub_enabled")


def downgrade() -> None:
    op.alter_column("users", "personal_hub_enabled", server_default="false")
