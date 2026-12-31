from datetime import date, datetime
from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.dialects.postgresql import ENUM as PgEnum
from sqlalchemy.dialects.postgresql import UUID as PgUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from family_api.db.base import Base, TimestampMixin

gym_weight_unit = PgEnum("lb", "kg", name="gym_weight_unit", create_type=False)
gym_measure = PgEnum("reps", "time", name="gym_measure", create_type=False)
gym_set_kind = PgEnum("warmup", "working", "drop", name="gym_set_kind", create_type=False)


class _MemberOwned(TimestampMixin):
    id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), primary_key=True)
    household_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("households.id", ondelete="CASCADE"), nullable=False
    )
    member_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True),
        ForeignKey("household_members.id", ondelete="CASCADE"),
        nullable=False,
    )


class GymSettings(_MemberOwned, Base):
    __tablename__ = "gym_settings"
    __table_args__ = (UniqueConstraint("member_id", name="uq_gym_settings_member"),)

    weight_unit: Mapped[str] = mapped_column(
        gym_weight_unit, nullable=False, server_default="lb"
    )


class GymCustomExercise(_MemberOwned, Base):
    """Archived, never deleted: routines may still use it."""

    __tablename__ = "gym_custom_exercises"
    __table_args__ = (Index("ix_gym_custom_exercises_member", "member_id"),)

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    primary_muscle: Mapped[str] = mapped_column(String(30), nullable=False)
    secondary_muscles: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, server_default="{}"
    )
    equipment: Mapped[str] = mapped_column(String(30), nullable=False)
    measure: Mapped[str] = mapped_column(gym_measure, nullable=False)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


_TARGET = (
    "num_nonnulls(target_min, target_max) IN (0, 2) AND target_min > 0 AND target_max >= target_min"
)


class GymRoutineSet(_MemberOwned, Base):
    """One planned set. Each has its own goal and weight."""

    __tablename__ = "gym_routine_sets"
    __table_args__ = (
        UniqueConstraint("routine_exercise_id", "position", name="uq_gym_routine_set_position"),
        CheckConstraint(_TARGET, name="ck_gym_routine_set_target"),
        CheckConstraint("weight_g >= 0", name="ck_gym_routine_set_weight"),
    )

    routine_exercise_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True),
        ForeignKey("gym_routine_exercises.id", ondelete="CASCADE"),
        nullable=False,
    )
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    kind: Mapped[str] = mapped_column(gym_set_kind, nullable=False)
    target_min: Mapped[int | None] = mapped_column(SmallInteger)
    target_max: Mapped[int | None] = mapped_column(SmallInteger)
    weight_g: Mapped[int | None] = mapped_column(Integer)
    to_failure: Mapped[bool] = mapped_column(Boolean, nullable=False)


class GymRoutineExercise(_MemberOwned, Base):
    """One line of a routine: a catalog exercise or one of the member's own.

    `exercise_key` has no foreign key because the catalog is a file.
    """

    __tablename__ = "gym_routine_exercises"
    __table_args__ = (
        UniqueConstraint("routine_id", "position", name="uq_gym_routine_exercise_position"),
        CheckConstraint(
            "num_nonnulls(exercise_key, custom_exercise_id) = 1",
            name="ck_gym_routine_exercise_one_source",
        ),
        CheckConstraint("sets > 0", name="ck_gym_routine_exercise_sets"),
        CheckConstraint(
            "num_nonnulls(target_min, target_max) IN (0, 2) "
            "AND target_min > 0 AND target_max >= target_min",
            name="ck_gym_routine_exercise_target",
        ),
        CheckConstraint(
            "num_nonnulls(rir_min, rir_max) IN (0, 2) AND rir_min >= 0 AND rir_max >= rir_min",
            name="ck_gym_routine_exercise_rir",
        ),
        CheckConstraint(
            "failure_sets BETWEEN 0 AND sets", name="ck_gym_routine_exercise_failure"
        ),
        CheckConstraint("rest_seconds >= 0", name="ck_gym_routine_exercise_rest"),
        CheckConstraint("start_weight_g >= 0", name="ck_gym_routine_exercise_weight"),
    )

    routine_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("gym_routines.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    exercise_key: Mapped[str | None] = mapped_column(String(120))
    custom_exercise_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("gym_custom_exercises.id", ondelete="RESTRICT")
    )
    # A summary of its sets for the API before this one, which writes and reads only
    # this while it is being replaced. Written from them, and read only without them.
    sets: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    # Reps or seconds, by the exercise's measure.
    target_min: Mapped[int | None] = mapped_column(SmallInteger)
    target_max: Mapped[int | None] = mapped_column(SmallInteger)
    rir_min: Mapped[int | None] = mapped_column(SmallInteger)
    rir_max: Mapped[int | None] = mapped_column(SmallInteger)
    failure_sets: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    rest_seconds: Mapped[int | None] = mapped_column(SmallInteger)
    start_weight_g: Mapped[int | None] = mapped_column(Integer)
    note: Mapped[str | None] = mapped_column(Text)

    custom_exercise: Mapped[GymCustomExercise | None] = relationship(lazy="raise", viewonly=True)
    planned_sets: Mapped[list[GymRoutineSet]] = relationship(
        order_by=GymRoutineSet.position, lazy="raise", viewonly=True
    )


class GymRoutine(_MemberOwned, Base):
    __tablename__ = "gym_routines"
    __table_args__ = (
        CheckConstraint("weekday BETWEEN 0 AND 6", name="ck_gym_routine_weekday"),
        Index("ix_gym_routines_member", "member_id"),
        Index(
            "uq_gym_routine_active_weekday", "member_id", "weekday",
            unique=True, postgresql_where=text("archived_at IS NULL"),
        ),
    )

    name: Mapped[str] = mapped_column(String(80), nullable=False)
    # 0 is Monday, as in `date.weekday()`.
    weekday: Mapped[int | None] = mapped_column(SmallInteger)
    notes: Mapped[str | None] = mapped_column(Text)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    exercises: Mapped[list[GymRoutineExercise]] = relationship(
        order_by=GymRoutineExercise.position, lazy="raise", viewonly=True
    )


class GymSet(_MemberOwned, Base):
    __tablename__ = "gym_sets"
    __table_args__ = (
        UniqueConstraint("session_exercise_id", "position", name="uq_gym_set_position"),
        CheckConstraint("weight_g >= 0", name="ck_gym_set_weight"),
        CheckConstraint(
            "num_nonnulls(reps, seconds) <= 1 AND reps >= 0 AND seconds >= 0",
            name="ck_gym_set_measure",
        ),
        CheckConstraint("rir >= 0", name="ck_gym_set_rir"),
        CheckConstraint(_TARGET, name="ck_gym_set_target"),
    )

    session_exercise_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True),
        ForeignKey("gym_session_exercises.id", ondelete="CASCADE"),
        nullable=False,
    )
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    kind: Mapped[str] = mapped_column(gym_set_kind, nullable=False)
    weight_g: Mapped[int | None] = mapped_column(Integer)
    reps: Mapped[int | None] = mapped_column(SmallInteger)
    seconds: Mapped[int | None] = mapped_column(SmallInteger)
    rir: Mapped[int | None] = mapped_column(SmallInteger)
    # The goal, copied from the routine.
    target_min: Mapped[int | None] = mapped_column(SmallInteger)
    target_max: Mapped[int | None] = mapped_column(SmallInteger)
    to_failure: Mapped[bool] = mapped_column(Boolean, nullable=False)
    done: Mapped[bool] = mapped_column(Boolean, nullable=False)


class GymSessionExercise(_MemberOwned, Base):
    """The goal is a copy: editing the routine does not rewrite what was trained."""

    __tablename__ = "gym_session_exercises"
    __table_args__ = (
        UniqueConstraint("session_id", "position", name="uq_gym_session_exercise_position"),
        CheckConstraint(
            "num_nonnulls(exercise_key, custom_exercise_id) = 1",
            name="ck_gym_session_exercise_one_source",
        ),
        CheckConstraint(
            "num_nonnulls(rir_min, rir_max) IN (0, 2) AND rir_min >= 0 AND rir_max >= rir_min",
            name="ck_gym_session_exercise_rir",
        ),
        CheckConstraint("rest_seconds >= 0", name="ck_gym_session_exercise_rest"),
    )

    session_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("gym_sessions.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    exercise_key: Mapped[str | None] = mapped_column(String(120))
    custom_exercise_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("gym_custom_exercises.id", ondelete="RESTRICT")
    )
    rir_min: Mapped[int | None] = mapped_column(SmallInteger)
    rir_max: Mapped[int | None] = mapped_column(SmallInteger)
    rest_seconds: Mapped[int | None] = mapped_column(SmallInteger)
    skipped: Mapped[bool] = mapped_column(Boolean, nullable=False)
    note: Mapped[str | None] = mapped_column(Text)

    custom_exercise: Mapped[GymCustomExercise | None] = relationship(lazy="raise", viewonly=True)
    sets: Mapped[list[GymSet]] = relationship(
        order_by=GymSet.position, lazy="raise", viewonly=True
    )


class GymSession(_MemberOwned, Base):
    __tablename__ = "gym_sessions"
    __table_args__ = (
        CheckConstraint("finished_at >= started_at", name="ck_gym_session_finished"),
        CheckConstraint("revision > 0", name="ck_gym_session_revision"),
        Index("ix_gym_sessions_member_started", "member_id", "started_at", "id"),
        Index(
            "uq_gym_session_unfinished", "member_id",
            unique=True, postgresql_where=text("finished_at IS NULL"),
        ),
    )

    routine_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("gym_routines.id", ondelete="SET NULL")
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    # The day of the household when it started, not the one of UTC.
    performed_on: Mapped[date] = mapped_column(Date, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str | None] = mapped_column(Text)
    # Grows by one with every change that is saved.
    revision: Mapped[int] = mapped_column(Integer, nullable=False)

    exercises: Mapped[list[GymSessionExercise]] = relationship(
        order_by=GymSessionExercise.position, lazy="raise", viewonly=True
    )
