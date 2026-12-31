"""The places a member was in, lives in or wants to go to. Always the caller's own."""

import json
from functools import lru_cache
from importlib import resources
from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.travel import TravelPlace
from family_api.errors import DomainError, NotFoundError
from family_api.ids import new_id
from family_api.periods import today_in

MAX_PLACES = 1000


class WishRepeatedError(DomainError):
    type_slug = "wish_repeated"
    status = 409
    title = "Ese lugar ya está en Quiero ir"


class InvalidYearError(DomainError):
    type_slug = "invalid_year"
    status = 422
    title = "El año solo va en un lugar donde ya estuviste, y no puede ser futuro"


class TooManyPlacesError(DomainError):
    type_slug = "too_many_places"
    status = 422
    title = "Llegaste al máximo de 1.000 lugares"


@lru_cache(maxsize=1)
def country_codes() -> frozenset[str]:
    """The countries of the web's map; `apps/web/scripts/build-travel-map.mjs` writes both."""
    file = resources.files("family_api").joinpath("data/countries.json")
    return frozenset(json.loads(file.read_text("utf-8")))


async def list_places(session: AsyncSession, member: HouseholdMember) -> list[TravelPlace]:
    """As they were added: the ids are time-ordered."""
    return list(
        await session.scalars(
            select(TravelPlace)
            .where(TravelPlace.member_id == member.id)
            .order_by(TravelPlace.id)
        )
    )


async def _one_at_a_time(session: AsyncSession, member: HouseholdMember) -> None:
    """Two tabs saving at once can neither leave two homes nor pass the limit."""
    await session.execute(
        select(HouseholdMember.id)
        .where(HouseholdMember.id == member.id)
        .with_for_update(key_share=True)
    )


async def _check_year(
    session: AsyncSession, member: HouseholdMember, status: str, year: int | None
) -> None:
    if year is None:
        return
    timezone = await session.scalar(
        select(Household.timezone).where(Household.id == member.household_id)
    )
    assert timezone is not None
    if status != "visited" or year > today_in(timezone).year:
        raise InvalidYearError


async def _save(session: AsyncSession, place: TravelPlace, **fields: Any) -> TravelPlace:
    """All or nothing: a home that is not saved leaves the one before."""
    try:
        async with session.begin_nested():
            if fields["status"] == "home" and place.status != "home":
                await session.execute(
                    update(TravelPlace)
                    .where(TravelPlace.member_id == place.member_id, TravelPlace.status == "home")
                    .values(status="visited")
                )
            for field, value in fields.items():
                setattr(place, field, value)
            session.add(place)
    except IntegrityError as exc:
        if "uq_travel_place_wish" not in str(exc.orig):
            raise
        raise WishRepeatedError from exc
    # The coordinates come back with the decimals that were kept.
    await session.refresh(place)
    return place


async def add_place(
    session: AsyncSession, member: HouseholdMember, fields: dict[str, Any]
) -> TravelPlace:
    await _check_year(session, member, fields["status"], fields["year"])
    await _one_at_a_time(session, member)
    saved = await session.scalar(
        select(func.count()).select_from(TravelPlace).where(TravelPlace.member_id == member.id)
    )
    if (saved or 0) >= MAX_PLACES:
        raise TooManyPlacesError
    place = TravelPlace(id=new_id(), household_id=member.household_id, member_id=member.id)
    return await _save(session, place, **fields)


async def update_place(
    session: AsyncSession, member: HouseholdMember, place_id: UUID, changes: dict[str, Any]
) -> TravelPlace:
    await _one_at_a_time(session, member)
    place = await session.scalar(
        select(TravelPlace)
        .where(TravelPlace.id == place_id, TravelPlace.member_id == member.id)
        .execution_options(populate_existing=True)
    )
    if place is None:
        raise NotFoundError
    status = changes.get("status", place.status)
    # Only a visit has a year, so it goes when the place stops being one.
    year = changes.get("year", place.year if status == "visited" else None)
    await _check_year(session, member, status, year)
    return await _save(session, place, status=status, year=year)


async def delete_place(session: AsyncSession, member: HouseholdMember, place_id: UUID) -> None:
    deleted = await session.scalar(
        delete(TravelPlace)
        .where(TravelPlace.id == place_id, TravelPlace.member_id == member.id)
        .returning(TravelPlace.id)
    )
    if deleted is None:
        raise NotFoundError
