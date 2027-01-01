"""Notes as pages inside pages, and the areas that order them.

Two new tables; nothing that exists changes. To go back, revert the code and
keep this migration. Downgrading deletes every note and area.

Revision ID: 0046_notes
Revises: 0045_lists
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0046_notes"
down_revision = "0045_lists"
branch_labels = None
depends_on = None


def _owner() -> list[sa.Column]:
    return [
        sa.Column(
            "household_id", sa.UUID(),
            sa.ForeignKey("households.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column(
            "member_id", sa.UUID(),
            sa.ForeignKey("household_members.id", ondelete="CASCADE"), nullable=False,
        ),
    ]


def _moments(*names: str) -> list[sa.Column]:
    return [
        sa.Column(name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False)
        for name in names
    ]


def upgrade() -> None:
    op.create_table(
        "areas",
        sa.Column("id", sa.UUID(), primary_key=True),
        *_owner(),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("icon", sa.String(30), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        *_moments("created_at", "updated_at"),
        sa.CheckConstraint("btrim(name) <> ''", name="ck_area_name"),
    )
    op.create_index("ix_areas_member", "areas", ["member_id", "position"])
    op.create_table(
        "notes",
        sa.Column("id", sa.UUID(), primary_key=True),
        *_owner(),
        sa.Column(
            "area_id", sa.UUID(), sa.ForeignKey("areas.id", ondelete="SET NULL"), nullable=True
        ),
        # Deleting a page for good takes what is inside of it.
        sa.Column(
            "parent_id", sa.UUID(), sa.ForeignKey("notes.id", ondelete="CASCADE"), nullable=True
        ),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(200), server_default="", nullable=False),
        sa.Column("icon", sa.String(30), nullable=True),
        sa.Column("content", postgresql.JSONB(), nullable=False),
        sa.Column("content_text", sa.Text(), server_default="", nullable=False),
        sa.Column("pinned", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        *_moments("edited_at", "created_at", "updated_at"),
        sa.CheckConstraint("parent_id <> id", name="ck_note_parent"),
        sa.CheckConstraint("content @> '{\"type\": \"doc\"}'", name="ck_note_content"),
    )
    op.create_index("ix_notes_member", "notes", ["member_id", "position"])
    op.create_index("ix_notes_area", "notes", ["area_id"])
    op.create_index("ix_notes_parent", "notes", ["parent_id"])


def downgrade() -> None:
    op.drop_table("notes")
    op.drop_table("areas")
