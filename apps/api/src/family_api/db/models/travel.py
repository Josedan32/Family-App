from decimal import Decimal
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, Numeric, SmallInteger, String, text
from sqlalchemy.dialects.postgresql import ENUM as PgEnum
from sqlalchemy.dialects.postgresql import UUID as PgUUID
from sqlalchemy.orm import Mapped, mapped_column

from family_api.db.base import Base, TimestampMixin

travel_status = PgEnum("visited", "wish", "home", name="travel_status", create_type=False)


class TravelPlace(Base, TimestampMixin):
    """A country, or a city of one: visited, wished for or home.

    `country_code` has no foreign key because the list of countries is a file.
    """

    __tablename__ = "travel_places"
    __table_args__ = (
        CheckConstraint("country_code ~ '^[A-Z]{2}$'", name="ck_travel_place_country"),
        CheckConstraint("btrim(city) <> ''", name="ck_travel_place_city"),
        CheckConstraint(
            "num_nonnulls(latitude, longitude) = 0 OR (num_nonnulls(latitude, longitude, city) = 3 "
            "AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)",
            name="ck_travel_place_coordinates",
        ),
        CheckConstraint(
            "year IS NULL OR (year >= 1900 AND status = 'visited')", name="ck_travel_place_year"
        ),
        Index("ix_travel_places_member", "member_id"),
        Index(
            "uq_travel_place_home", "member_id",
            unique=True, postgresql_where=text("status = 'home'"),
        ),
        Index(
            "uq_travel_place_wish", "member_id", "country_code", text("lower(coalesce(city, ''))"),
            unique=True, postgresql_where=text("status = 'wish'"),
        ),
    )

    id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), primary_key=True)
    household_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("households.id", ondelete="CASCADE"), nullable=False
    )
    member_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True),
        ForeignKey("household_members.id", ondelete="CASCADE"),
        nullable=False,
    )
    status: Mapped[str] = mapped_column(travel_status, nullable=False)
    country_code: Mapped[str] = mapped_column(String(2), nullable=False)
    city: Mapped[str | None] = mapped_column(String(120))
    latitude: Mapped[Decimal | None] = mapped_column(Numeric(7, 4))
    longitude: Mapped[Decimal | None] = mapped_column(Numeric(7, 4))
    year: Mapped[int | None] = mapped_column(SmallInteger)
