"""Due-date and budget notices.

`users.notice_emails_enabled` is off until each person turns it on.
`notice_log` holds what was emailed and what was dismissed, never the notices
themselves: those are worked out on every read.

To go back, revert the code and keep this migration: the previous version
ignores both. Downgrading forgets who asked for emails and what was sent.

Revision ID: 0036_notices
Revises: 0035_card_plans
"""

import sqlalchemy as sa
from alembic import op

revision = "0036_notices"
down_revision = "0035_card_plans"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "notice_emails_enabled", sa.Boolean(), nullable=False, server_default="false"
        ),
    )
    op.create_table(
        "notice_log",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "household_id", sa.UUID(), sa.ForeignKey("households.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "member_id", sa.UUID(), sa.ForeignKey("household_members.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("notice_key", sa.String(120), nullable=False),
        sa.Column("stage", sa.String(10), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.UniqueConstraint("member_id", "notice_key", "stage", name="uq_notice_log"),
        sa.CheckConstraint(
            "stage IN ('soon', 'tomorrow', 'overdue', 'exceeded', 'dismissed')",
            name="ck_notice_log_stage",
        ),
    )


def downgrade() -> None:
    op.drop_table("notice_log")
    op.drop_column("users", "notice_emails_enabled")
