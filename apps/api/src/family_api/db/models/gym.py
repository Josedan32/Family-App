from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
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
