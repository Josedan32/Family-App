"""Travel: where a member was, lives and wants to go. Private to each member."""

import json
from importlib import resources
from typing import Any
from uuid import uuid4

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import HouseholdMember
from family_api.db.models.travel import TravelPlace
from family_api.ids import new_id
from family_api.periods import today_in
from family_api.services import travel as travel_service

from .test_personal_hub_access import _joined, _register, set_hub_access

PLACES = "/api/v1/me/hub/travel/places"
MEDELLIN = {"country_code": "CO", "city": "Medellín", "latitude": 6.2753, "longitude": -75.575}
THIS_YEAR = today_in("America/Bogota").year

Headers = dict[str, str]


@pytest_asyncio.fixture
async def daniel(client: AsyncClient) -> Headers:
    headers = await _register(client, "Daniel")
    await client.post("/api/v1/households", json={"name": "Hogar"}, headers=headers)
    return headers


@pytest_asyncio.fixture
async def ana(client: AsyncClient, daniel: Headers) -> Headers:
    return await _joined(client, daniel, "Ana", "admin")


async def _post(client: AsyncClient, headers: Headers, **body: Any) -> Any:
    return await client.post(
        PLACES, json={"status": "visited", "country_code": "PE", **body}, headers=headers
    )


async def _add(client: AsyncClient, headers: Headers, **body: Any) -> dict[str, Any]:
    created = await _post(client, headers, **body)
    assert created.status_code == 201, created.text
    return created.json()


async def _patch(client: AsyncClient, headers: Headers, id: str, **body: Any) -> Any:
    return await client.patch(f"{PLACES}/{id}", json=body, headers=headers)


async def _places(client: AsyncClient, headers: Headers) -> list[dict[str, Any]]:
    listed = await client.get(PLACES, headers=headers)
    assert listed.status_code == 200
    return listed.json()


@pytest.mark.asyncio
async def test_a_country_and_a_city_come_back_as_saved(client, daniel) -> None:
    assert await _places(client, daniel) == []

    city = await _add(client, daniel, **MEDELLIN, year=2019)
    country = await _add(client, daniel, status="wish", country_code="JP")

    assert city == {"id": city["id"], "status": "visited", **MEDELLIN, "year": 2019}
    assert country == {
        "id": country["id"], "status": "wish", "country_code": "JP",
        "city": None, "latitude": None, "longitude": None, "year": None,
    }
    assert await _places(client, daniel) == sorted([city, country], key=lambda p: p["id"])


@pytest.mark.asyncio
async def test_coordinates_keep_four_decimals_and_a_city_can_have_none(client, daniel) -> None:
    exact = await _add(client, daniel, city="Cusco", latitude=-13.518333, longitude=-71.978056)
    unlisted = await _add(client, daniel, city="  Aguas Calientes ")

    assert (exact["latitude"], exact["longitude"]) == (-13.5183, -71.9781)
    assert (unlisted["city"], unlisted["latitude"]) == ("Aguas Calientes", None)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "body",
    [
        {"country_code": "ZZ"}, {"country_code": "co"}, {"country_code": "AQ"},
        {"country_code": None}, {"status": "lived"}, {"status": None},
        {"city": "x" * 121}, {"city": "   "},
        {"city": "Lima", "latitude": -12.0}, {"city": "Lima", "longitude": -77.0},
        {"latitude": -12.0, "longitude": -77.0},
        {"city": "Lima", "latitude": 90.1, "longitude": 0},
        {"city": "Lima", "latitude": 0, "longitude": -180.1},
        {"year": 1899}, {"year": THIS_YEAR + 1}, {"year": 2019.5},
        {"status": "wish", "year": 2019}, {"status": "home", "year": 2019},
    ],
)
async def test_what_does_not_make_sense_is_refused(client, daniel, body) -> None:
    refused = await _post(client, daniel, **body)

    assert refused.status_code == 422, refused.text
    assert await _places(client, daniel) == []


@pytest.mark.asyncio
async def test_the_year_goes_from_1900_to_the_current_one_of_the_household(
    client, daniel, monkeypatch
) -> None:
    await _add(client, daniel, year=1900)
    await _add(client, daniel, year=THIS_YEAR)

    seen = []
    real = travel_service.today_in

    def ahead(timezone: str):
        seen.append(timezone)
        return real(timezone).replace(year=THIS_YEAR + 1, day=1)

    monkeypatch.setattr(travel_service, "today_in", ahead)
    await _add(client, daniel, year=THIS_YEAR + 1)
    assert seen == ["America/Bogota"]


@pytest.mark.asyncio
async def test_a_new_home_turns_the_one_before_into_visited(client, daniel) -> None:
    first = await _add(client, daniel, status="home", **MEDELLIN)
    second = await _add(client, daniel, status="home", country_code="ES")

    assert {p["id"]: p["status"] for p in await _places(client, daniel)} == {
        first["id"]: "visited", second["id"]: "home",
    }

    # The same by editing, and saying it again changes nothing.
    for _ in range(2):
        assert (await _patch(client, daniel, first["id"], status="home")).status_code == 200
        assert {p["id"]: p["status"] for p in await _places(client, daniel)} == {
            first["id"]: "home", second["id"]: "visited",
        }


@pytest.mark.asyncio
async def test_a_home_that_is_refused_leaves_the_one_before(client, daniel) -> None:
    home = await _add(client, daniel, status="home", country_code="CO")

    assert (await _post(client, daniel, status="home", country_code="ZZ")).status_code == 422
    assert await _places(client, daniel) == [home]


@pytest.mark.asyncio
async def test_each_person_has_a_home_of_their_own(client, daniel, ana) -> None:
    mine = await _add(client, daniel, status="home", country_code="CO")
    theirs = await _add(client, ana, status="home", country_code="CO")

    assert await _places(client, daniel) == [mine]
    assert await _places(client, ana) == [theirs]


@pytest.mark.asyncio
async def test_a_wish_is_not_repeated(client, daniel, ana) -> None:
    await _add(client, daniel, status="wish", country_code="JP")
    await _add(client, daniel, status="wish", country_code="JP", city="Kioto")
    been = await _add(client, daniel, country_code="JP")

    for body in ({}, {"city": "kioto"}):
        repeated = await _post(client, daniel, status="wish", country_code="JP", **body)
        assert (repeated.status_code, repeated.json()["type"]) == (409, "wish_repeated")
    edited = await _patch(client, daniel, been["id"], status="wish")
    assert (edited.status_code, edited.json()["type"]) == (409, "wish_repeated")

    # Someone else's wish, and trips to where one has already been, do not count.
    await _add(client, ana, status="wish", country_code="JP")
    await _add(client, daniel, country_code="JP")
    assert len(await _places(client, daniel)) == 4


@pytest.mark.asyncio
async def test_a_wish_becomes_visited_with_or_without_a_year(client, daniel) -> None:
    wish = await _add(client, daniel, status="wish", **MEDELLIN)

    been = await _patch(client, daniel, wish["id"], status="visited", year=2024)
    assert been.json() == {**wish, "status": "visited", "year": 2024}
    assert await _places(client, daniel) == [been.json()]

    # Only what is sent changes, and null takes the year away.
    same = await _patch(client, daniel, wish["id"], status="visited")
    assert same.json()["year"] == 2024
    without = await _patch(client, daniel, wish["id"], year=None)
    assert (without.json()["status"], without.json()["year"]) == ("visited", None)


@pytest.mark.asyncio
async def test_the_year_goes_when_it_is_no_longer_a_visit(client, daniel) -> None:
    for status in ("wish", "home"):
        place = await _add(client, daniel, country_code="JP", year=2019)
        changed = await _patch(client, daniel, place["id"], status=status)
        assert (changed.json()["status"], changed.json()["year"]) == (status, None)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "body",
    [
        {"status": None}, {"status": "lived"}, {"year": 1899}, {"year": THIS_YEAR + 1},
        {"year": 2019}, {"status": "home", "year": 2019},
    ],
)
async def test_an_edit_that_does_not_make_sense_is_refused(client, daniel, body) -> None:
    wish = await _add(client, daniel, status="wish")

    assert (await _patch(client, daniel, wish["id"], **body)).status_code == 422
    assert await _places(client, daniel) == [wish]


@pytest.mark.asyncio
async def test_an_edit_changes_only_the_status_and_the_year(client, daniel) -> None:
    place = await _add(client, daniel, **MEDELLIN)

    edited = await _patch(client, daniel, place["id"], country_code="JP", city="Kioto", year=2020)

    assert edited.json() == {**place, "year": 2020}


@pytest.mark.asyncio
async def test_a_place_is_deleted_once(client, daniel) -> None:
    place = await _add(client, daniel)

    assert (await client.delete(f"{PLACES}/{place['id']}", headers=daniel)).status_code == 204
    assert (await client.delete(f"{PLACES}/{place['id']}", headers=daniel)).status_code == 404
    assert await _places(client, daniel) == []


@pytest.mark.asyncio
async def test_no_role_opens_the_places_of_another_member(client, daniel, ana) -> None:
    # Both are administrators.
    mine = await _add(client, daniel, year=2019)
    theirs = await _add(client, ana, country_code="JP")

    assert await _places(client, daniel) == [mine]
    assert await _places(client, ana) == [theirs]
    for id in (mine["id"], str(uuid4())):
        for answer in (
            await _patch(client, ana, id, status="wish"),
            await client.delete(f"{PLACES}/{id}", headers=ana),
        ):
            assert (answer.status_code, answer.json()["type"]) == (404, "not_found")
    assert await _places(client, daniel) == [mine]


@pytest.mark.asyncio
async def test_a_closed_hub_closes_every_travel_route(client, daniel, db_session) -> None:
    place = await _add(client, daniel)
    await set_hub_access(db_session, "daniel@example.com", False)

    one = f"{PLACES}/{place['id']}"
    assert [
        (await client.get(PLACES, headers=daniel)).status_code,
        (await _post(client, daniel)).status_code,
        (await _patch(client, daniel, place["id"], year=2020)).status_code,
        (await client.delete(one, headers=daniel)).status_code,
    ] == [404] * 4


@pytest.mark.asyncio
async def test_a_person_keeps_a_thousand_places_at_most(
    client, daniel, ana, monkeypatch
) -> None:
    assert travel_service.MAX_PLACES == 1000
    monkeypatch.setattr(travel_service, "MAX_PLACES", 2)
    await _add(client, ana)
    kept = [await _add(client, daniel), await _add(client, daniel)]

    refused = await _post(client, daniel)

    assert (refused.status_code, refused.json()["type"]) == (422, "too_many_places")
    assert (await _patch(client, daniel, kept[0]["id"], year=2020)).status_code == 200
    await client.delete(f"{PLACES}/{kept[0]['id']}", headers=daniel)
    await _add(client, daniel)


def _row(member: HouseholdMember, **fields: Any) -> TravelPlace:
    return TravelPlace(
        id=new_id(), household_id=member.household_id, member_id=member.id,
        **{"status": "visited", "country_code": "PE", **fields},
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("fields", "constraint"),
    [
        ({"country_code": "pe"}, "ck_travel_place_country"),
        ({"city": " "}, "ck_travel_place_city"),
        ({"city": "Lima", "latitude": 1}, "ck_travel_place_coordinates"),
        ({"latitude": 1, "longitude": 1}, "ck_travel_place_coordinates"),
        ({"city": "Lima", "latitude": 91, "longitude": 1}, "ck_travel_place_coordinates"),
        ({"city": "Lima", "latitude": 1, "longitude": 181}, "ck_travel_place_coordinates"),
        ({"year": 1899}, "ck_travel_place_year"),
        ({"status": "wish", "year": 2019}, "ck_travel_place_year"),
        ({"status": "home"}, "uq_travel_place_home"),
        ({"status": "wish", "city": "LIMA"}, "uq_travel_place_wish"),
        ({"status": "wish"}, "uq_travel_place_wish"),
    ],
)
async def test_the_database_holds_the_rules_too(
    client, daniel, db_session: AsyncSession, fields, constraint
) -> None:
    member = await db_session.scalar(select(HouseholdMember))
    db_session.add_all([
        _row(member, status="home"), _row(member, status="wish"),
        _row(member, status="wish", city="Lima"),
    ])
    await db_session.flush()

    with pytest.raises(IntegrityError, match=constraint):
        async with db_session.begin_nested():
            db_session.add(_row(member, **fields))


@pytest.mark.asyncio
async def test_places_go_with_the_member(client, daniel, db_session: AsyncSession) -> None:
    await _add(client, daniel)
    member_id = await db_session.scalar(select(HouseholdMember.id))

    await db_session.execute(delete(HouseholdMember).where(HouseholdMember.id == member_id))

    assert await db_session.scalar(select(func.count()).select_from(TravelPlace)) == 0


def test_the_country_list_is_the_one_of_the_map() -> None:
    stored = json.loads(
        resources.files("family_api").joinpath("data/countries.json").read_text("utf-8")
    )
    assert travel_service.country_codes() == frozenset(stored)
    assert {"CO", "GF", "SG", "VA", "XK"} <= travel_service.country_codes()
