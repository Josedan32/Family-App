"""Gym, part of the personal hub: settings, own exercises and routines.

Four new tables; nothing that exists changes. The exercise catalog is a file of
the API, so `exercise_key` has no foreign key.

To go back, revert the code and keep this migration. Downgrading deletes every
routine and own exercise.

Revision ID: 0037_gym
Revises: 0036_notices
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, ENUM

revision = "0037_gym"
down_revision = "0036_notices"
branch_labels = None
depends_on = None

WEIGHT_UNIT = ENUM("lb", "kg", name="gym_weight_unit", create_type=False)
MEASURE = ENUM("reps", "time", name="gym_measure", create_type=False)


def _owned_columns() -> list[sa.Column]:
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
    op.execute("CREATE TYPE gym_weight_unit AS ENUM ('lb', 'kg')")
    op.execute("CREATE TYPE gym_measure AS ENUM ('reps', 'time')")

    op.create_table(
        "gym_settings",
        *_owned_columns(),
        sa.Column("weight_unit", WEIGHT_UNIT, nullable=False, server_default="lb"),
        *_timestamps(),
        sa.UniqueConstraint("member_id", name="uq_gym_settings_member"),
    )
    op.create_table(
        "gym_custom_exercises",
        *_owned_columns(),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("primary_muscle", sa.String(30), nullable=False),
        sa.Column("secondary_muscles", ARRAY(sa.Text()), nullable=False, server_default="{}"),
        sa.Column("equipment", sa.String(30), nullable=False),
        sa.Column("measure", MEASURE, nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamps(),
    )
    op.create_index("ix_gym_custom_exercises_member", "gym_custom_exercises", ["member_id"])
    op.create_table(
        "gym_routines",
        *_owned_columns(),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("weekday", sa.SmallInteger(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamps(),
        sa.CheckConstraint("weekday BETWEEN 0 AND 6", name="ck_gym_routine_weekday"),
    )
    op.create_index("ix_gym_routines_member", "gym_routines", ["member_id"])
    op.create_index(
        "uq_gym_routine_active_weekday", "gym_routines", ["member_id", "weekday"],
        unique=True, postgresql_where=sa.text("archived_at IS NULL"),
    )
    op.create_table(
        "gym_routine_exercises",
        *_owned_columns(),
        sa.Column(
            "routine_id", sa.UUID(),
            sa.ForeignKey("gym_routines.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("exercise_key", sa.String(120), nullable=True),
        sa.Column(
            "custom_exercise_id", sa.UUID(),
            sa.ForeignKey("gym_custom_exercises.id", ondelete="RESTRICT"), nullable=True,
        ),
        sa.Column("sets", sa.SmallInteger(), nullable=False),
        sa.Column("target_min", sa.SmallInteger(), nullable=True),
        sa.Column("target_max", sa.SmallInteger(), nullable=True),
        sa.Column("rir_min", sa.SmallInteger(), nullable=True),
        sa.Column("rir_max", sa.SmallInteger(), nullable=True),
        sa.Column("failure_sets", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("rest_seconds", sa.SmallInteger(), nullable=True),
        sa.Column("start_weight_g", sa.Integer(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        *_timestamps(),
        sa.UniqueConstraint("routine_id", "position", name="uq_gym_routine_exercise_position"),
        sa.CheckConstraint(
            "num_nonnulls(exercise_key, custom_exercise_id) = 1",
            name="ck_gym_routine_exercise_one_source",
        ),
        sa.CheckConstraint("sets > 0", name="ck_gym_routine_exercise_sets"),
        sa.CheckConstraint(
            "num_nonnulls(target_min, target_max) IN (0, 2) "
            "AND target_min > 0 AND target_max >= target_min",
            name="ck_gym_routine_exercise_target",
        ),
        sa.CheckConstraint(
            "num_nonnulls(rir_min, rir_max) IN (0, 2) AND rir_min >= 0 AND rir_max >= rir_min",
            name="ck_gym_routine_exercise_rir",
        ),
        sa.CheckConstraint(
            "failure_sets BETWEEN 0 AND sets", name="ck_gym_routine_exercise_failure"
        ),
        sa.CheckConstraint("rest_seconds >= 0", name="ck_gym_routine_exercise_rest"),
        sa.CheckConstraint("start_weight_g >= 0", name="ck_gym_routine_exercise_weight"),
    )


def downgrade() -> None:
    for table in (
        "gym_routine_exercises", "gym_routines", "gym_custom_exercises", "gym_settings",
    ):
        op.drop_table(table)
    op.execute("DROP TYPE gym_measure")
    op.execute("DROP TYPE gym_weight_unit")
