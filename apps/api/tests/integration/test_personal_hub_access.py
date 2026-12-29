import sys
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession, create_async_engine

from family_api.db.models.user import User

from . import test_migration_0032_counts_on as throwaway
from .test_dashboard import _household

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from personal_hub import set_hub_access  # noqa: E402

OVERVIEW = "/api/v1/me/hub/finance-overview?period=2026-09"


async def _register(client: AsyncClient, name: str) -> dict[str, str]:
    registered = await client.post(
        "/api/v1/auth/register",
        json={
            "email": f"{name.lower()}@example.com",
            "password": "correct-horse-battery",
            "display_name": name,
        },
    )
    return {"Authorization": f"Bearer {registered.json()['access_token']}"}


async def _joined(client: AsyncClient, admin: dict[str, str], name: str, role: str) -> dict:
    invite = await client.post(
        "/api/v1/households/current/invites", json={"role_granted": role}, headers=admin
    )
    headers = await _register(client, name)
    joined = await client.post(
        "/api/v1/households/join", json={"code": invite.json()["code"]}, headers=headers
    )
    assert joined.is_success
    return headers


async def _hub(client: AsyncClient, headers: dict[str, str]) -> tuple[bool, int]:
    me = await client.get("/api/v1/auth/me", headers=headers)
    access = await client.get("/api/v1/me/hub/access", headers=headers)
    return me.json()["personal_hub_enabled"], access.status_code


@pytest.mark.asyncio
async def test_whoever_creates_a_household_has_the_hub(client: AsyncClient) -> None:
    creator = await _register(client, "Daniel")
    await client.post("/api/v1/households", json={"name": "Hogar"}, headers=creator)

    assert await _hub(client, creator) == (True, 200)


@pytest.mark.asyncio
@pytest.mark.parametrize("role", ["admin", "adult", "teen", "guest"])
async def test_whoever_joins_with_a_code_has_the_hub(client: AsyncClient, role: str) -> None:
    creator = await _register(client, "Daniel")
    await client.post("/api/v1/households", json={"name": "Hogar"}, headers=creator)

    joined = await _joined(client, creator, "Ana", role)

    current = (await client.get("/api/v1/households/current", headers=creator)).json()
    assert next(m["role"] for m in current["members"] if m["display_name"] == "Ana") == role
    assert await _hub(client, joined) == (True, 200)


@pytest.mark.asyncio
async def test_closing_one_persons_hub_leaves_the_others(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    # The admin on purpose: the role does not keep it open.
    admin, papa, _ = await _household(client)

    await set_hub_access(db_session, "daniel@example.com", False)

    assert await _hub(client, admin) == (False, 404)
    denied = await client.get("/api/v1/me/hub/access", headers=admin)
    assert denied.json()["type"] == "not_found"
    assert await _hub(client, papa) == (True, 200)


@pytest.mark.asyncio
@pytest.mark.parametrize("enabled", [True, False])
async def test_profile_update_cannot_change_the_hub(
    client: AsyncClient, db_session: AsyncSession, enabled: bool
) -> None:
    admin, _, _ = await _household(client)
    await set_hub_access(db_session, "daniel@example.com", enabled)

    await client.patch(
        "/api/v1/me/profile",
        json={"display_name": "Daniel", "personal_hub_enabled": not enabled},
        headers=admin,
    )

    me = await client.get("/api/v1/auth/me", headers=admin)
    assert me.json()["personal_hub_enabled"] is enabled


async def _spend(
    client: AsyncClient, headers: dict[str, str], category_id: str, amount: int, limit: int
) -> None:
    spent = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [category_id],
            "amount_minor": amount, "occurred_on": "2026-09-05",
        },
        headers=headers,
    )
    limited = await client.put(
        f"/api/v1/me/hub/budgets/{category_id}", json={"amount_minor": limit}, headers=headers
    )
    assert (spent.status_code, limited.status_code) == (201, 200)


@pytest.mark.asyncio
@pytest.mark.parametrize("role", ["admin", "adult"])
async def test_each_member_sees_only_their_own_hub(client: AsyncClient, role: str) -> None:
    daniel = await _register(client, "Daniel")
    await client.post("/api/v1/households", json={"name": "Hogar"}, headers=daniel)
    ana = await _joined(client, daniel, "Ana", role)
    categories = await client.get("/api/v1/categories?kind=expense", headers=daniel)
    comida, salud = (
        next(c["id"] for c in categories.json() if c["name"] == name)
        for name in ("Comida", "Salud")
    )
    await _spend(client, daniel, comida, 70_000, 500_000)
    await _spend(client, ana, comida, 20_000, 90_000)
    await _spend(client, ana, salud, 5_000, 40_000)

    seen = []
    for headers in (daniel, ana):
        body = (await client.get(OVERVIEW, headers=headers)).json()
        seen.append(
            (
                body["summary"]["expenses_minor"],
                {c["name"]: c["amount_minor"] for c in body["categories"]},
                {
                    b["name"]: (b["limit_minor"], b["spent_minor"])
                    for b in body["budgets"]
                    if b["limit_minor"] is not None
                },
            )
        )

    assert seen == [
        (70_000, {"Comida": 70_000}, {"Comida": (500_000, 70_000)}),
        (
            25_000,
            {"Comida": 20_000, "Salud": 5_000},
            {"Comida": (90_000, 20_000), "Salud": (40_000, 5_000)},
        ),
    ]


async def _add_user(conn: AsyncConnection, email: str) -> None:
    await conn.execute(
        text(
            "INSERT INTO users (id, email, password_hash, display_name) "
            "VALUES (gen_random_uuid(), :email, 'x', 'X')"
        ),
        {"email": email},
    )


async def _flags(conn: AsyncConnection) -> dict[str, bool]:
    rows = await conn.execute(text("SELECT email, personal_hub_enabled FROM users"))
    return {row.email: row.personal_hub_enabled for row in rows}


@pytest.mark.asyncio
async def test_0033_opens_the_hub_to_existing_and_new_users(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(throwaway, "THROWAWAY_DB", "family_migration_0033")
    drop = "DROP DATABASE IF EXISTS family_migration_0033 WITH (FORCE)"
    await throwaway._admin(drop, "CREATE DATABASE family_migration_0033")
    engine = create_async_engine(throwaway._url("family_migration_0033"))
    try:
        throwaway._alembic("upgrade", "0032_card_counts_on")
        async with engine.begin() as conn:
            await _add_user(conn, "before@example.com")
            assert await _flags(conn) == {"before@example.com": False}

        throwaway._alembic("upgrade", "0033_personal_hub_for_all")
        async with engine.begin() as conn:
            await _add_user(conn, "after@example.com")
            assert await _flags(conn) == {"before@example.com": True, "after@example.com": True}

        # Down: only the default goes back.
        throwaway._alembic("downgrade", "0032_card_counts_on")
        async with engine.begin() as conn:
            await _add_user(conn, "between@example.com")
            assert await _flags(conn) == {
                "before@example.com": True,
                "after@example.com": True,
                "between@example.com": False,
            }

        throwaway._alembic("upgrade", "0033_personal_hub_for_all")
        async with engine.connect() as conn:
            assert set((await _flags(conn)).values()) == {True}
    finally:
        await engine.dispose()
        await throwaway._admin(drop)


@pytest.mark.asyncio
async def test_the_script_switches_access_on_and_off(make_user, db_session: AsyncSession) -> None:
    await make_user(email="daniel@example.com")
    stored = select(User.personal_hub_enabled).where(User.email == "daniel@example.com")

    assert await set_hub_access(db_session, "daniel@example.com", True) is True
    assert await db_session.scalar(stored) is True
    assert await set_hub_access(db_session, "daniel@example.com", False) is True
    assert await db_session.scalar(stored) is False


@pytest.mark.asyncio
async def test_the_script_reports_an_unknown_email(db_session: AsyncSession) -> None:
    assert await set_hub_access(db_session, "nobody@example.com", True) is False
