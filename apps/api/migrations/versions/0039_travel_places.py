"""Places a member was in, lives in or wants to go to.

One new table; nothing that exists changes. To go back, revert the code and keep
this migration. Downgrading deletes every saved place.

Revision ID: 0039_travel_places
Revises: 0038_gym_sessions
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ENUM

revision = "0039_travel_places"
down_revision = "0038_gym_sessions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE TYPE travel_status AS ENUM ('visited', 'wish', 'home')")
    op.create_table(
        "travel_places",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "household_id", sa.UUID(),
            sa.ForeignKey("households.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column(
            "member_id", sa.UUID(),
            sa.ForeignKey("household_members.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column(
            "status", ENUM("visited", "wish", "home", name="travel_status", create_type=False),
            nullable=False,
        ),
        sa.Column("country_code", sa.String(2), nullable=False),
        sa.Column("city", sa.String(120), nullable=True),
        sa.Column("latitude", sa.Numeric(7, 4), nullable=True),
        sa.Column("longitude", sa.Numeric(7, 4), nullable=True),
        sa.Column("year", sa.SmallInteger(), nullable=True),
        *(
            sa.Column(
                name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
            )
            for name in ("created_at", "updated_at")
        ),
        sa.CheckConstraint("country_code ~ '^[A-Z]{2}$'", name="ck_travel_place_country"),
        sa.CheckConstraint("btrim(city) <> ''", name="ck_travel_place_city"),
        sa.CheckConstraint(
            "num_nonnulls(latitude, longitude) = 0 OR (num_nonnulls(latitude, longitude, city) = 3 "
            "AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)",
            name="ck_travel_place_coordinates",
        ),
        sa.CheckConstraint(
            "year IS NULL OR (year >= 1900 AND status = 'visited')", name="ck_travel_place_year"
        ),
    )
    op.create_index("ix_travel_places_member", "travel_places", ["member_id"])
    op.create_index(
        "uq_travel_place_home", "travel_places", ["member_id"],
        unique=True, postgresql_where=sa.text("status = 'home'"),
    )
    op.create_index(
        "uq_travel_place_wish", "travel_places",
        ["member_id", "country_code", sa.text("lower(coalesce(city, ''))")],
        unique=True, postgresql_where=sa.text("status = 'wish'"),
    )


def downgrade() -> None:
    op.drop_table("travel_places")
    op.execute("DROP TYPE travel_status")
