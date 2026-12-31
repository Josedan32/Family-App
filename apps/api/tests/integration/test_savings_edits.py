"""Correcting a savings goal: its terms, its entries, or the goal itself."""

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.savings import SavingsEntry
from family_api.db.models.transaction import Transaction

GOALS = "/api/v1/me/savings-goals"
Headers = dict[str, str]

DEPOSIT = {"kind": "deposit", "amount_minor": 500_000, "occurred_on": "2026-08-10"}
WITHDRAWAL = {"kind": "withdrawal", "amount_minor": 200_000, "occurred_on": "2026-09-12"}


async def _register(client: AsyncClient, name: str) -> Headers:
    registered = await client.post(
        "/api/v1/auth/register",
        json={"email": f"{name}@example.com", "password": "correct-horse-battery",
              "display_name": name},
    )
    return {"Authorization": f"Bearer {registered.json()['access_token']}"}


@pytest.fixture
async def admin(client: AsyncClient) -> Headers:
    headers = await _register(client, "daniel")
    await client.post("/api/v1/households", json={"name": "Hogar"}, headers=headers)
    return headers


@pytest.fixture
async def mama(client: AsyncClient, admin: Headers) -> Headers:
    invite = await client.post(
        "/api/v1/households/current/invites", json={"role_granted": "adult"}, headers=admin
    )
    headers = await _register(client, "mama")
    await client.post(
        "/api/v1/households/join", json={"code": invite.json()["code"]}, headers=headers
    )
    return headers


async def _goal(client: AsyncClient, headers: Headers, *entries: dict[str, object]) -> str:
    created = await client.post(
        GOALS,
        json={"name": "Moto", "target_amount_minor": 800_000, "target_date": "2027-06-30",
              "priority": "alta"},
        headers=headers,
    )
    goal_id = str(created.json()["id"])
    for entry in entries:
        await client.post(f"{GOALS}/{goal_id}/entries", json=entry, headers=headers)
    return goal_id


async def _entries(client: AsyncClient, headers: Headers, goal_id: str) -> dict[str, str]:
    """Entry id by kind."""
    listed = await client.get(f"{GOALS}/{goal_id}/entries", headers=headers)
    return {e["kind"]: e["id"] for e in listed.json()}


async def _balance(client: AsyncClient, headers: Headers, goal_id: str) -> int:
    return int((await client.get(f"{GOALS}/{goal_id}", headers=headers)).json()["balance_minor"])


async def _income(client: AsyncClient, headers: Headers, period: str) -> int:
    summary = await client.get(f"/api/v1/me/monthly-summary?period={period}", headers=headers)
    return int(summary.json()["income_minor"])


async def test_every_term_can_be_edited(client: AsyncClient, admin: Headers) -> None:
    goal_id = await _goal(client, admin)

    edited = await client.patch(
        f"{GOALS}/{goal_id}",
        json={"name": "Carro", "target_amount_minor": 900_000, "target_date": "2027-12-31",
              "priority": "baja"},
        headers=admin,
    )

    assert edited.status_code == 200
    stored = (await client.get(f"{GOALS}/{goal_id}", headers=admin)).json()
    assert edited.json() == stored
    assert (stored["name"], stored["target_amount_minor"]) == ("Carro", 900_000)
    assert (stored["target_date"], stored["priority"]) == ("2027-12-31", "baja")


async def test_a_null_date_takes_it_away_and_the_rest_stays(
    client: AsyncClient, admin: Headers
) -> None:
    goal_id = await _goal(client, admin)

    await client.patch(f"{GOALS}/{goal_id}", json={"target_date": None}, headers=admin)

    stored = (await client.get(f"{GOALS}/{goal_id}", headers=admin)).json()
    assert (stored["target_date"], stored["days_remaining"]) == (None, None)
    assert (stored["name"], stored["priority"]) == ("Moto", "alta")


async def test_a_target_below_what_is_saved_reaches_the_goal(
    client: AsyncClient, admin: Headers
) -> None:
    goal_id = await _goal(client, admin, DEPOSIT)

    edited = await client.patch(
        f"{GOALS}/{goal_id}", json={"target_amount_minor": 400_000}, headers=admin
    )

    assert edited.json()["state"] == "completado"
    assert edited.json()["balance_minor"] == 500_000


@pytest.mark.parametrize(
    "body",
    [
        {"name": ""}, {"name": "x" * 81}, {"name": None},
        {"target_amount_minor": 0}, {"target_amount_minor": None},
        {"priority": "urgente"}, {"priority": None},
    ],
)
async def test_the_limits_are_those_of_a_new_goal(
    client: AsyncClient, admin: Headers, body: dict[str, object]
) -> None:
    goal_id = await _goal(client, admin)
    edited = await client.patch(f"{GOALS}/{goal_id}", json=body, headers=admin)
    assert edited.status_code == 422


async def test_a_used_goal_is_not_edited_nor_loses_entries(
    client: AsyncClient, admin: Headers
) -> None:
    goal_id = await _goal(client, admin, {**DEPOSIT, "amount_minor": 800_000})
    entry_id = (await _entries(client, admin, goal_id))["deposit"]
    used = await client.post(f"{GOALS}/{goal_id}/use", json={}, headers=admin)
    assert used.status_code == 200

    for refused in (
        await client.patch(f"{GOALS}/{goal_id}", json={"name": "Carro"}, headers=admin),
        await client.delete(f"{GOALS}/{goal_id}/entries/{entry_id}", headers=admin),
    ):
        assert refused.status_code == 409
        assert refused.json()["type"] == "goal_used"
    assert await _balance(client, admin, goal_id) == 800_000


async def test_only_a_goal_without_entries_is_deleted(
    client: AsyncClient, admin: Headers
) -> None:
    goal_id = await _goal(client, admin, DEPOSIT)

    refused = await client.delete(f"{GOALS}/{goal_id}", headers=admin)
    assert refused.status_code == 409
    assert refused.json()["type"] == "goal_has_entries"
    assert refused.json()["title"] == "Elimina primero los movimientos de la meta"

    entry_id = (await _entries(client, admin, goal_id))["deposit"]
    removed = await client.delete(f"{GOALS}/{goal_id}/entries/{entry_id}", headers=admin)
    assert removed.status_code == 204
    assert (await client.delete(f"{GOALS}/{goal_id}", headers=admin)).status_code == 204
    assert (await client.get(GOALS, headers=admin)).json() == []


async def test_deleting_a_deposit_lowers_the_balance(
    client: AsyncClient, admin: Headers
) -> None:
    goal_id = await _goal(client, admin, DEPOSIT, WITHDRAWAL)
    income = await _income(client, admin, "2026-09")
    entry_id = (await _entries(client, admin, goal_id))["deposit"]

    await client.delete(f"{GOALS}/{goal_id}/entries/{entry_id}", headers=admin)

    assert await _balance(client, admin, goal_id) == -200_000
    assert await _income(client, admin, "2026-09") == income == 200_000


async def test_deleting_a_withdrawal_takes_its_income_away(
    client: AsyncClient, admin: Headers, db_session: AsyncSession
) -> None:
    other_goal = await _goal(client, admin, DEPOSIT, {**WITHDRAWAL, "amount_minor": 50_000})
    goal_id = await _goal(client, admin, DEPOSIT, WITHDRAWAL)
    assert await _income(client, admin, "2026-09") == 250_000
    assert await _balance(client, admin, goal_id) == 300_000

    entry_id = (await _entries(client, admin, goal_id))["withdrawal"]
    removed = await client.delete(f"{GOALS}/{goal_id}/entries/{entry_id}", headers=admin)

    assert removed.status_code == 204
    assert await _income(client, admin, "2026-09") == 50_000
    assert await _balance(client, admin, goal_id) == 500_000
    kept = (await _entries(client, admin, other_goal))["withdrawal"]
    mirrors = await db_session.scalars(
        select(Transaction.source_id).where(Transaction.source == "savings_withdrawal")
    )
    assert [str(source_id) for source_id in mirrors] == [kept]


async def test_an_entry_is_only_deleted_through_its_own_goal(
    client: AsyncClient, admin: Headers, db_session: AsyncSession
) -> None:
    goal_id = await _goal(client, admin, DEPOSIT)
    other_goal = await _goal(client, admin)
    entry_id = (await _entries(client, admin, goal_id))["deposit"]

    refused = await client.delete(f"{GOALS}/{other_goal}/entries/{entry_id}", headers=admin)

    assert refused.status_code == 404
    assert len((await db_session.scalars(select(SavingsEntry))).all()) == 1


async def test_nobody_touches_another_members_goal_not_even_an_admin(
    client: AsyncClient, admin: Headers, mama: Headers
) -> None:
    goal_id = await _goal(client, mama, DEPOSIT)
    empty_id = await _goal(client, mama)
    entry_id = (await _entries(client, mama, goal_id))["deposit"]

    for refused in (
        await client.patch(f"{GOALS}/{goal_id}", json={"name": "x"}, headers=admin),
        await client.delete(f"{GOALS}/{empty_id}", headers=admin),
        await client.delete(f"{GOALS}/{goal_id}/entries/{entry_id}", headers=admin),
    ):
        assert refused.status_code == 404
        assert refused.json()["type"] == "not_found"
    assert await _balance(client, mama, goal_id) == 500_000
    assert len((await client.get(GOALS, headers=mama)).json()) == 2
