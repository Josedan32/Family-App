"""Gym sessions, and every set of a routine on its own.

Four new tables; nothing that exists changes. What was planned is copied into
the session, so editing a routine does not rewrite the past. Each exercise of a
saved routine gets as many sets as it had. Its old columns stay, as a summary
that the previous version of the API can still read and write.

To go back, revert the code and keep this migration. Downgrading deletes every
recorded session, and leaves each routine with that summary.

Revision ID: 0038_gym_sessions
Revises: 0037_gym
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ENUM

revision = "0038_gym_sessions"
down_revision = "0037_gym"
branch_labels = None
depends_on = None

TARGET = (
    "num_nonnulls(target_min, target_max) IN (0, 2) AND target_min > 0 AND target_max >= target_min"
)
SET_KIND = ENUM("warmup", "working", "drop", name="gym_set_kind", create_type=False)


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
    op.execute("CREATE TYPE gym_set_kind AS ENUM ('warmup', 'working', 'drop')")

    op.create_table(
        "gym_sessions",
        *_owned_columns(),
        sa.Column(
            "routine_id", sa.UUID(),
            sa.ForeignKey("gym_routines.id", ondelete="SET NULL"), nullable=True,
        ),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("performed_on", sa.Date(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("revision", sa.Integer(), nullable=False),
        *_timestamps(),
        sa.CheckConstraint("finished_at >= started_at", name="ck_gym_session_finished"),
        sa.CheckConstraint("revision > 0", name="ck_gym_session_revision"),
    )
    op.create_index(
        "ix_gym_sessions_member_started", "gym_sessions", ["member_id", "started_at", "id"]
    )
    op.create_index(
        "uq_gym_session_unfinished", "gym_sessions", ["member_id"],
        unique=True, postgresql_where=sa.text("finished_at IS NULL"),
    )
    op.create_table(
        "gym_session_exercises",
        *_owned_columns(),
        sa.Column(
            "session_id", sa.UUID(),
            sa.ForeignKey("gym_sessions.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("exercise_key", sa.String(120), nullable=True),
        sa.Column(
            "custom_exercise_id", sa.UUID(),
            sa.ForeignKey("gym_custom_exercises.id", ondelete="RESTRICT"), nullable=True,
        ),
        sa.Column("rir_min", sa.SmallInteger(), nullable=True),
        sa.Column("rir_max", sa.SmallInteger(), nullable=True),
        sa.Column("rest_seconds", sa.SmallInteger(), nullable=True),
        sa.Column("skipped", sa.Boolean(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        *_timestamps(),
        sa.UniqueConstraint("session_id", "position", name="uq_gym_session_exercise_position"),
        sa.CheckConstraint(
            "num_nonnulls(exercise_key, custom_exercise_id) = 1",
            name="ck_gym_session_exercise_one_source",
        ),
        sa.CheckConstraint(
            "num_nonnulls(rir_min, rir_max) IN (0, 2) AND rir_min >= 0 AND rir_max >= rir_min",
            name="ck_gym_session_exercise_rir",
        ),
        sa.CheckConstraint("rest_seconds >= 0", name="ck_gym_session_exercise_rest"),
    )
    op.create_table(
        "gym_sets",
        *_owned_columns(),
        sa.Column(
            "session_exercise_id", sa.UUID(),
            sa.ForeignKey("gym_session_exercises.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("kind", SET_KIND, nullable=False),
        sa.Column("weight_g", sa.Integer(), nullable=True),
        sa.Column("reps", sa.SmallInteger(), nullable=True),
        sa.Column("seconds", sa.SmallInteger(), nullable=True),
        sa.Column("rir", sa.SmallInteger(), nullable=True),
        sa.Column("target_min", sa.SmallInteger(), nullable=True),
        sa.Column("target_max", sa.SmallInteger(), nullable=True),
        sa.Column("to_failure", sa.Boolean(), nullable=False),
        sa.Column("done", sa.Boolean(), nullable=False),
        *_timestamps(),
        sa.UniqueConstraint("session_exercise_id", "position", name="uq_gym_set_position"),
        sa.CheckConstraint("weight_g >= 0", name="ck_gym_set_weight"),
        sa.CheckConstraint(
            "num_nonnulls(reps, seconds) <= 1 AND reps >= 0 AND seconds >= 0",
            name="ck_gym_set_measure",
        ),
        sa.CheckConstraint("rir >= 0", name="ck_gym_set_rir"),
        sa.CheckConstraint(TARGET, name="ck_gym_set_target"),
    )

    op.create_table(
        "gym_routine_sets",
        *_owned_columns(),
        sa.Column(
            "routine_exercise_id", sa.UUID(),
            sa.ForeignKey("gym_routine_exercises.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("kind", SET_KIND, nullable=False),
        sa.Column("target_min", sa.SmallInteger(), nullable=True),
        sa.Column("target_max", sa.SmallInteger(), nullable=True),
        sa.Column("weight_g", sa.Integer(), nullable=True),
        sa.Column("to_failure", sa.Boolean(), nullable=False),
        *_timestamps(),
        sa.UniqueConstraint(
            "routine_exercise_id", "position", name="uq_gym_routine_set_position"
        ),
        sa.CheckConstraint(TARGET, name="ck_gym_routine_set_target"),
        sa.CheckConstraint("weight_g >= 0", name="ck_gym_routine_set_weight"),
    )
    # As many as each exercise had, alike, and the last ones to failure.
    op.execute(
        """
        INSERT INTO gym_routine_sets (
            id, household_id, member_id, routine_exercise_id, position,
            kind, target_min, target_max, weight_g, to_failure
        )
        SELECT gen_random_uuid(), e.household_id, e.member_id, e.id, n - 1,
               'working', e.target_min, e.target_max, e.start_weight_g,
               n > e.sets - e.failure_sets
        FROM gym_routine_exercises e CROSS JOIN LATERAL generate_series(1, e.sets) n
        """
    )


def downgrade() -> None:
    for table in ("gym_routine_sets", "gym_sets", "gym_session_exercises", "gym_sessions"):
        op.drop_table(table)
    op.execute("DROP TYPE gym_set_kind")
