"""Which modules each person sees, and who may switch them."""

import asyncio
from datetime import date

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.config import get_settings
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.user import User
from family_api.db.session import engine_for, session_factory_for
from family_api.ids import new_id
from family_api.services import modules
from family_api.services import notices as notice_service
from family_api.services.households import create_household

from . import test_migration_0038_gym_sessions as throwaway
from .test_credit_card_figures import _at, _billed_card
from .test_dashboard import _household
from .test_notices import _debt
from .test_personal_hub_access import set_hub_access

MODULES = "/api/v1/modules"
PERSONAL = [
    "finances", "savings", "debts", "cards", "budgets", "loans", "gym", "travel", "lists", "notes",
]
HOUSEHOLD = ["pot", "chores"]


async def _off(client: AsyncClient, headers: dict) -> list[str]:
    listed = await client.get(MODULES, headers=headers)
    return [m["key"] for m in listed.json()["modules"] if not m["enabled"]]


async def _switch(client: AsyncClient, headers: dict, key: str, enabled: bool) -> int:
    answer = await client.put(f"{MODULES}/{key}", json={"enabled": enabled}, headers=headers)
    return answer.status_code


@pytest.mark.asyncio
async def test_everything_starts_on(client: AsyncClient) -> None:
    admin, papa, _ = await _household(client)

    for headers, is_admin in ((admin, True), (papa, False)):
        listed = await client.get(MODULES, headers=headers)
        assert listed.json() == {
            "modules": [
                *(
                    {"key": key, "scope": "personal", "enabled": True, "can_edit": True}
                    for key in PERSONAL
                ),
                *(
                    {"key": key, "scope": "household", "enabled": True, "can_edit": is_admin}
                    for key in HOUSEHOLD
                ),
            ]
        }


@pytest.mark.asyncio
@pytest.mark.parametrize("key", PERSONAL)
async def test_a_personal_module_is_each_persons_own(client: AsyncClient, key: str) -> None:
    admin, papa, _ = await _household(client)

    assert await _switch(client, papa, key, False) == 204

    assert await _off(client, papa) == [key]
    assert await _off(client, admin) == []


@pytest.mark.asyncio
@pytest.mark.parametrize("key", HOUSEHOLD)
async def test_the_administrator_switches_a_household_module_for_everyone(
    client: AsyncClient, key: str
) -> None:
    admin, papa, _ = await _household(client)

    assert await _switch(client, admin, key, False) == 204
    assert (await _off(client, admin), await _off(client, papa)) == ([key], [key])

    assert await _switch(client, admin, key, True) == 204
    assert (await _off(client, admin), await _off(client, papa)) == ([], [])


@pytest.mark.asyncio
@pytest.mark.parametrize("key", HOUSEHOLD)
async def test_nobody_else_switches_a_household_module(client: AsyncClient, key: str) -> None:
    admin, papa, _ = await _household(client)

    denied = await client.put(f"{MODULES}/{key}", json={"enabled": False}, headers=papa)

    assert (denied.status_code, denied.json()["type"]) == (403, "forbidden_role")
    assert await _off(client, admin) == []


@pytest.mark.asyncio
@pytest.mark.parametrize("key", ["home", "household", "settings", "habits"])
async def test_what_is_not_a_module_cannot_be_switched(client: AsyncClient, key: str) -> None:
    admin, _, _ = await _household(client)

    assert await _switch(client, admin, key, False) == 404


@pytest.mark.asyncio
async def test_switching_twice_leaves_it_as_once(client: AsyncClient) -> None:
    admin, _, _ = await _household(client)

    for enabled, off in ((False, ["gym"]), (False, ["gym"]), (True, []), (True, [])):
        assert await _switch(client, admin, "gym", enabled) == 204
        assert await _off(client, admin) == off


@pytest.mark.asyncio
async def test_without_the_personal_space_only_the_household_ones_exist(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    admin, _, _ = await _household(client)
    await set_hub_access(db_session, "daniel@example.com", False)

    listed = await client.get(MODULES, headers=admin)

    assert [m["key"] for m in listed.json()["modules"]] == HOUSEHOLD
    assert await _switch(client, admin, "gym", False) == 404
    assert await _switch(client, admin, "chores", False) == 204


@pytest.mark.asyncio
async def test_an_account_without_a_household_has_no_modules(client: AsyncClient) -> None:
    registered = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "sola@example.com", "password": "correct-horse-battery",
            "display_name": "Sola",
        },
    )
    headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}

    assert (await client.get(MODULES, headers=headers)).status_code == 404


@pytest.mark.asyncio
async def test_a_module_off_changes_no_permission_or_figure(client: AsyncClient) -> None:
    admin, _, _ = await _household(client)
    categories = await client.get("/api/v1/categories?kind=expense", headers=admin)
    category = next(c["id"] for c in categories.json() if c["name"] == "Comida")
    spent = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [category],
            "amount_minor": 70_000, "occurred_on": "2026-09-05",
        },
        headers=admin,
    )
    assert spent.status_code == 201
    reads = [
        "/api/v1/households/current",
        "/api/v1/dashboard?period=2026-09",
        "/api/v1/me/monthly-summary?period=2026-09",
        "/api/v1/me/hub/finance-overview?period=2026-09",
        "/api/v1/me/hub/gym/routines",
        "/api/v1/me/hub/travel/places",
        "/api/v1/me/hub/lists",
        "/api/v1/me/hub/areas",
        "/api/v1/me/hub/notes",
        "/api/v1/chores",
    ]
    before = [await client.get(path, headers=admin) for path in reads]

    for key in PERSONAL + HOUSEHOLD:
        assert await _switch(client, admin, key, False) == 204

    after = [await client.get(path, headers=admin) for path in reads]
    assert [r.status_code for r in after] == [200] * len(reads)
    assert [r.json() for r in after] == [r.json() for r in before]


@pytest.mark.asyncio
async def test_the_notices_of_a_module_off_wait_until_it_is_back(
    db_session: AsyncSession, make_user, monkeypatch: pytest.MonkeyPatch
) -> None:
    member, _ = await _billed_card(db_session, make_user)
    today = date(2025, 12, 26)
    _at(monkeypatch, today)
    await _debt(db_session, member)

    async def kinds() -> set[str]:
        return {n.kind for n in await notice_service.notices_on(db_session, member, today)}

    assert await kinds() == {"card_payment", "debt_installment"}
    await modules.switch(db_session, member, "cards", False)
    assert await kinds() == {"debt_installment"}
    await modules.switch(db_session, member, "debts", False)
    assert await kinds() == set()
    await modules.switch(db_session, member, "cards", True)
    await modules.switch(db_session, member, "debts", True)
    assert await kinds() == {"card_payment", "debt_installment"}


@pytest.mark.asyncio
async def test_two_switches_at_once_both_stay() -> None:
    engine = engine_for(get_settings().test_database_url)
    factory = session_factory_for(engine)
    email = "modules-at-once@example.com"
    async with factory() as session:
        user = User(id=new_id(), email=email, password_hash="x", display_name="Ana")
        session.add(user)
        await session.flush()
        household, member = await create_household(session, user, "Hogar")
        await session.commit()
    try:

        async def switch_off(key: str) -> None:
            async with factory() as session:
                own = await session.get_one(HouseholdMember, member.id)
                # Loaded first, so a stale copy in memory would lose the other.
                await session.get_one(User, own.user_id)
                await modules.switch(session, own, key, False)
                await session.commit()

        await asyncio.gather(*(switch_off(key) for key in PERSONAL))

        async with factory() as session:
            stored = select(User.disabled_modules).where(User.id == user.id)
            assert sorted(await session.scalar(stored) or []) == sorted(PERSONAL)
    finally:
        async with factory() as session:
            await session.execute(delete(Household).where(Household.id == household.id))
            await session.execute(delete(User).where(User.id == user.id))
            await session.commit()
        await engine.dispose()


@pytest.mark.asyncio
async def test_0042_leaves_everyone_with_everything_on(monkeypatch: pytest.MonkeyPatch) -> None:
    database = "family_migration_0042"
    monkeypatch.setattr(throwaway, "THROWAWAY_DB", database)
    drop = f"DROP DATABASE IF EXISTS {database} WITH (FORCE)"
    await throwaway._run("postgres", drop, f"CREATE DATABASE {database}")
    try:
        throwaway._alembic("upgrade", "0041_credit_card_face")
        await throwaway._run(
            database,
            "INSERT INTO users (id, email, password_hash, display_name)"
            " VALUES (gen_random_uuid(), 'before@example.com', 'x', 'Before')",
            "INSERT INTO households (id, name, created_by)"
            " SELECT gen_random_uuid(), 'Hogar', id FROM users",
        )
        for _ in range(2):
            throwaway._alembic("upgrade", "0042_modules_and_welcome")
            for table in ("users", "households"):
                [row] = await throwaway._run(database, f"SELECT disabled_modules FROM {table}")
                assert row.disabled_modules == []
            await throwaway._run(
                database,
                "INSERT INTO users (id, email, password_hash, display_name)"
                " VALUES (gen_random_uuid(), 'after@example.com', 'x', 'After')",
            )
            states = await throwaway._run(
                database, "SELECT email, welcome FROM users ORDER BY email"
            )
            assert [tuple(row) for row in states] == [
                ("after@example.com", "pending"), ("before@example.com", "offered"),
            ]
            await throwaway._run(
                database, "DELETE FROM users WHERE email = 'after@example.com'"
            )
            throwaway._alembic("downgrade", "0041_credit_card_face")
        assert len(await throwaway._run(database, "SELECT id FROM users")) == 1
    finally:
        await throwaway._run("postgres", drop)

