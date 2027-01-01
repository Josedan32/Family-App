"""Deleting your own account.

What is personal is gone, what the household shares stays under no one's name,
and nobody else's records change.
"""

from collections.abc import Collection
from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.base import Base
from family_api.db.models.areas import Area
from family_api.db.models.chore import MemberAbsence
from family_api.db.models.contribution import Contribution
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.household_expense import HouseholdExpense
from family_api.db.models.notes import Note
from family_api.db.models.seeded import VisibilitySetting
from family_api.db.models.transaction import Transaction
from family_api.db.models.user import PasswordResetToken, RefreshToken, User
from family_api.services.household_move import PERSONAL

from .test_data_export import fill_every_module
from .test_household_move import TODAY, Headers, World, world

__all__ = ["world"]

PATH = "/me/account/deletion"
PASSWORD = "correct-horse-battery"
NAME = "Miembro eliminado"


async def _delete(world: World, who: Headers, password: str = PASSWORD) -> Response:
    return await world.call("POST", PATH, who, {"password": password})


async def _deleted(world: World, who: Headers) -> None:
    response = await _delete(world, who)
    assert response.status_code == 204, response.text
    world.session.expire_all()


async def _user(session: AsyncSession, name: str) -> User | None:
    found: User | None = await session.scalar(
        select(User).where(User.email == f"{name}@move.example.com")
    )
    return found


async def _user_id(session: AsyncSession, name: str) -> UUID:
    user = await _user(session, name)
    assert user is not None
    return user.id


async def _rows(session: AsyncSession, but: Collection[Any] = ()) -> dict[str, set[str]]:
    """Every row of the database, except those that name one of `but`."""
    found = {}
    for table in Base.metadata.sorted_tables:
        rows = (await session.execute(select(table))).all()
        found[table.name] = {str(tuple(r)) for r in rows if not any(v in but for v in r)}
    return found


async def _loan(world: World, lender: Headers, borrower: Headers) -> Any:
    return await world.ok("POST", "/loans", lender, {
        "lender_member_id": await world.member_id(lender),
        "borrower_member_id": await world.member_id(borrower),
        "amount_minor": 70_000, "lent_on": TODAY.isoformat(),
    })


async def _shared_life(world: World) -> None:
    """Papá pays into the pot, pays for the household and settles a loan."""
    await world.pay_into_the_pot(world.daniel, world.papa)
    await world.ok("POST", "/household-expenses", world.papa, {
        "category_id": await world.category(world.papa, "Comida"), "amount_minor": 90_000,
        "occurred_on": TODAY.isoformat(), "name": "Mercado", "funding": "member",
        "paid_by_member_id": await world.member_id(world.papa), "counts_as_contribution": True,
    })
    loan = await _loan(world, world.papa, world.daniel)
    await world.ok("POST", f"/loans/{loan['id']}/payments", world.daniel, {
        "amount_minor": 70_000, "paid_on": TODAY.isoformat(),
    })


@pytest.mark.asyncio
async def test_it_asks_for_a_session(client: AsyncClient) -> None:
    assert (await client.get(f"/api/v1{PATH}")).status_code == 401
    body = {"password": PASSWORD}
    assert (await client.post(f"/api/v1{PATH}", json=body)).status_code == 401


@pytest.mark.asyncio
async def test_the_wrong_password_deletes_nothing(world: World) -> None:
    await world.spend(world.papa, "Comida", 20_000, "Almuerzo")
    before = await _rows(world.session)
    response = await _delete(world, world.papa, "not-the-password")
    assert (response.status_code, response.json()["type"]) == (400, "incorrect_password")
    assert await _rows(world.session) == before


@pytest.mark.asyncio
async def test_guessing_the_password_has_a_limit(world: World) -> None:
    answers = [(await _delete(world, world.papa, "not-the-password")).status_code for _ in range(6)]
    assert answers == [400] * 5 + [429]


@pytest.mark.asyncio
async def test_everything_personal_is_gone(world: World) -> None:
    await fill_every_module(world, world.papa)
    await _shared_life(world)
    papa = UUID(await world.member_id(world.papa))

    await _deleted(world, world.papa)

    left = {
        model.__tablename__: await world.session.scalar(
            select(func.count()).select_from(model).where(model.member_id == papa)
        )
        for model in PERSONAL
    }
    # Only what a contribution and a household expense are tied to.
    assert {name: count for name, count in left.items() if count} == {"transactions": 2}
    sources = await world.session.scalars(
        select(Transaction.source).where(Transaction.member_id == papa)
    )
    assert set(sources) == {"contribution", "household_expense"}


@pytest.mark.asyncio
async def test_what_the_household_shares_stays_under_no_ones_name(world: World) -> None:
    await _shared_life(world)
    papa = await world.member_id(world.papa)
    member = await world.session.get_one(HouseholdMember, UUID(papa))
    member.relationship = "Padre"
    await world.session.flush()
    await world.ok("PATCH", "/me/profile", world.papa, {"birth_date": "1970-01-01"})

    await _deleted(world, world.papa)

    # The household expense counted as a contribution too.
    for model, kept in ((Contribution, 2), (HouseholdExpense, 1)):
        assert await world.session.scalar(select(func.count()).select_from(model)) == kept
    assert len(await world.ok("GET", "/loans", world.daniel)) == 1
    people = (await world.ok("GET", "/households/current", world.daniel))["members"]
    [gone] = [person for person in people if person["id"] == papa]
    assert (gone["display_name"], gone["status"]) == (NAME, "inactive")
    assert (gone["relationship"], gone["age"], gone["photo_url"]) == (None, None, None)


@pytest.mark.asyncio
async def test_nobody_sees_the_finances_that_were_public(world: World) -> None:
    levels = {m: "public" for m in ("income", "expenses", "savings", "debts")}
    await world.ok("PUT", "/me/visibility", world.papa, levels)
    papa = UUID(await world.member_id(world.papa))
    await _deleted(world, world.papa)
    left = await world.session.scalars(
        select(VisibilitySetting.level).where(VisibilitySetting.member_id == papa)
    )
    assert set(left) == {"private"}


@pytest.mark.asyncio
async def test_no_one_elses_records_change(world: World) -> None:
    await fill_every_module(world, world.papa)
    await fill_every_module(world, world.daniel)
    await fill_every_module(world, world.ana)
    await _shared_life(world)
    session = world.session
    mine = [UUID(await world.member_id(world.papa)), await _user_id(session, "papa")]
    before = await _rows(session, but=mine)
    # Rows of papa's that name only what they are part of.
    parts = {
        "transaction_categories", "recurring_rule_categories", "credit_card_purchases",
        "credit_card_payments", "credit_card_statements", "debt_payments", "savings_entries",
        "list_items",
    }

    await _deleted(world, world.papa)

    after = await _rows(session, but=mine)
    for table, rows in before.items():
        if table in parts:
            # Three people filled every module: two of them still have theirs.
            assert after[table] <= rows and len(after[table]) >= len(rows) * 2 // 3, table
        else:
            assert after[table] == rows, table


@pytest.mark.asyncio
async def test_the_account_is_closed_at_once(world: World) -> None:
    login = {"email": "papa@move.example.com", "password": PASSWORD}
    other = await world.ok("POST", "/auth/login", {}, login)
    user_id = await _user_id(world.session, "papa")

    await _deleted(world, world.papa)

    # The access token was good for some more minutes.
    assert (await world.call("GET", "/auth/me", world.papa)).status_code == 401
    refresh = {"refresh_token": other["refresh_token"]}
    assert (await world.call("POST", "/auth/refresh", {}, refresh)).status_code == 401
    assert (await world.call("POST", "/auth/login", {}, login)).status_code == 401
    for model in (RefreshToken, PasswordResetToken):
        kept = select(func.count()).select_from(model).where(model.user_id == user_id)
        assert await world.session.scalar(kept) == 0
    closed = await world.session.get_one(User, user_id)
    assert "papa" not in closed.email
    assert (await world.call(
        "POST", "/auth/login", {}, {"email": closed.email, "password": ""}
    )).status_code in (401, 422)


@pytest.mark.asyncio
async def test_the_email_can_be_used_again_and_starts_from_nothing(world: World) -> None:
    await world.spend(world.papa, "Comida", 20_000, "Almuerzo")
    await _deleted(world, world.papa)
    again = await world.register("papa")
    assert (await world.call("GET", "/households/current", again)).status_code == 404
    assert (await world.join(again, world.daniel)).status_code == 201
    assert await world.movements(again) == []


@pytest.mark.asyncio
async def test_the_only_administrator_names_another_first(world: World) -> None:
    before = await _rows(world.session)
    response = await _delete(world, world.daniel)
    assert (response.status_code, response.json()["type"]) == (409, "last_admin")
    assert await _rows(world.session) == before

    papa = await world.member_id(world.papa)
    await world.ok("PATCH", f"/households/current/members/{papa}", world.daniel, {"role": "admin"})
    await _deleted(world, world.daniel)
    assert (await world.call("GET", "/households/current", world.papa)).status_code == 200


@pytest.mark.asyncio
async def test_an_open_family_loan_holds_it(world: World) -> None:
    loan = await _loan(world, world.papa, world.daniel)
    response = await _delete(world, world.papa)
    assert (response.status_code, response.json()["type"]) == (409, "open_family_loan")
    await world.ok("POST", f"/loans/{loan['id']}/payments", world.daniel, {
        "amount_minor": 70_000, "paid_on": TODAY.isoformat(),
    })
    await _deleted(world, world.papa)


@pytest.mark.asyncio
async def test_someone_alone_takes_the_household_with_them(world: World) -> None:
    await fill_every_module(world, world.ana)
    await world.pay_into_the_pot(world.ana, world.ana)
    user_id = await _user_id(world.session, "ana")
    home = (await world.ok("GET", "/households/current", world.ana))["id"]

    await _deleted(world, world.ana)

    assert await world.session.get(Household, UUID(home)) is None
    assert await world.session.get(User, user_id) is None
    for table in Base.metadata.sorted_tables:
        if "household_id" in table.c:
            count = select(func.count()).where(table.c.household_id == UUID(home))
            assert await world.session.scalar(count) == 0, table.name


@pytest.mark.asyncio
async def test_a_household_someone_else_passed_through_stays_closed(world: World) -> None:
    await world.spend(world.papa, "Comida", 20_000, "Almuerzo")
    await world.remove(world.daniel, await world.member_id(world.papa))
    code = await world.invite(world.daniel)
    home = UUID((await world.ok("GET", "/households/current", world.daniel))["id"])

    await _deleted(world, world.daniel)

    assert await world.session.get(Household, home) is not None
    answer = await world.call("POST", "/households/join", world.papa, {"code": code})
    assert answer.json()["type"] == "invite_revoked"
    # Papá's things were waiting there, and they still are.
    await world.ok("POST", "/households", world.papa, {"name": "Casa de Papá"})
    assert await world.movements(world.papa) == [("Almuerzo", 20_000, "Comida")]


@pytest.mark.asyncio
async def test_the_last_one_to_delete_takes_what_was_left(world: World) -> None:
    await _shared_life(world)
    home = UUID((await world.ok("GET", "/households/current", world.daniel))["id"])
    users = [await _user_id(world.session, name) for name in ("daniel", "papa")]
    await _deleted(world, world.papa)
    await _deleted(world, world.daniel)
    assert await world.session.get(Household, home) is None
    for user_id in users:
        assert await world.session.get(User, user_id) is None


@pytest.mark.asyncio
async def test_someone_who_moved_leaves_nothing_personal_in_either(world: World) -> None:
    await _shared_life(world)
    await world.move(world.papa, world.ana)
    user_id = await _user_id(world.session, "papa")
    await _deleted(world, world.papa)
    members = list(await world.session.scalars(
        select(HouseholdMember.id).where(HouseholdMember.user_id == user_id)
    ))
    assert len(members) == 2
    left = await world.session.scalars(
        select(Transaction.source).where(Transaction.member_id.in_(members))
    )
    assert sorted(left) == ["contribution", "household_expense"]


@pytest.mark.asyncio
async def test_someone_without_a_household_can_leave_too(world: World) -> None:
    nadie = await world.register("nadie")
    assert (await world.ok("GET", PATH, nadie)) == {
        "household_name": None, "household": "none", "deletes": {}, "blocked_by": None,
    }
    await _deleted(world, nadie)
    assert await _user(world.session, "nadie") is None


@pytest.mark.asyncio
async def test_the_preview_says_what_goes_and_changes_nothing(world: World) -> None:
    await world.spend(world.papa, "Comida", 20_000, "Almuerzo")
    await world.pay_into_the_pot(world.daniel, world.papa)
    before = await _rows(world.session)

    papa = await world.ok("GET", PATH, world.papa)
    assert (papa["household_name"], papa["household"]) == ("Familia", "stays")
    # The one behind the contribution stays with it.
    assert papa["deletes"]["movements"] == 1
    assert papa["blocked_by"] is None
    assert (await world.ok("GET", PATH, world.daniel))["blocked_by"]["type"] == "last_admin"
    assert (await world.ok("GET", PATH, world.ana))["household"] == "deleted"
    await world.remove(world.daniel, await world.member_id(world.papa))
    assert (await world.ok("GET", PATH, world.daniel))["household"] == "closes"
    assert (await world.ok("GET", PATH, world.papa))["household"] == "left"

    after = await _rows(world.session)
    assert {k for k in before if before[k] != after[k]} <= {"household_members"}


@pytest.mark.asyncio
async def test_why_someone_was_away_goes_with_them(world: World) -> None:
    papa = UUID(await world.member_id(world.papa))
    await world.ok("POST", "/me/absences", world.papa, {
        "starts_on": TODAY.isoformat(), "ends_on": TODAY.isoformat(), "reason": "Cirugía",
    })
    await _deleted(world, world.papa)
    left = select(func.count()).select_from(MemberAbsence).where(MemberAbsence.member_id == papa)
    assert await world.session.scalar(left) == 0


@pytest.mark.asyncio
async def test_notes_and_areas_go_and_those_of_others_stay(world: World) -> None:
    areas, notes = "/me/hub/areas", "/me/hub/notes"
    for who in (world.papa, world.daniel):
        area = await world.ok("POST", areas, who, {"name": "Trabajo", "icon": "briefcase"})
        sent = {"title": "Reunión", "area_id": area["id"]}
        top = (await world.ok("POST", notes, who, sent))["note"]
        for title in ("Acta", "Borrador"):
            sent = {"title": title, "parent_id": top["id"]}
            inside = (await world.ok("POST", notes, who, sent))["note"]
        await world.ok("DELETE", f"{notes}/{inside['id']}", who)
    before = [await world.ok("GET", path, world.daniel) for path in (areas, notes)]
    papa = UUID(await world.member_id(world.papa))

    await _deleted(world, world.papa)

    for model in (Area, Note):
        owners = (await world.session.scalars(select(model.member_id))).all()
        assert len(owners) == (1 if model is Area else 3) and papa not in owners
    assert [await world.ok("GET", path, world.daniel) for path in (areas, notes)] == before
