from datetime import date, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from .test_budgets import _category_id, _open_hub
from .test_dashboard import _household
from .test_personal_hub_access import set_hub_access

URL = "/api/v1/me/hub/finance-overview"


async def _overview(client: AsyncClient, headers: dict, period: str) -> dict:
    response = await client.get(f"{URL}?period={period}", headers=headers)
    assert response.status_code == 200
    return response.json()


async def _move(
    client: AsyncClient, headers: dict, kind: str, names: list[str], amount: int, on: str
) -> None:
    ids = [await _category_id(client, headers, kind, name) for name in names]
    response = await client.post(
        "/api/v1/me/transactions",
        json={"kind": kind, "category_ids": ids, "amount_minor": amount, "occurred_on": on},
        headers=headers,
    )
    assert response.status_code == 201


async def _goal(client: AsyncClient, headers: dict, *entries: tuple[str, int, str]) -> str:
    created = await client.post(
        "/api/v1/me/savings-goals",
        json={"name": "Viaje", "target_amount_minor": 100_000},
        headers=headers,
    )
    goal_id = created.json()["id"]
    for kind, amount, on in entries:
        response = await client.post(
            f"/api/v1/me/savings-goals/{goal_id}/entries",
            json={"kind": kind, "amount_minor": amount, "occurred_on": on},
            headers=headers,
        )
        assert response.status_code == 201
    return goal_id


def _balances(body: dict) -> dict[str, int]:
    return {m["period"]: m["savings_balance_minor"] for m in body["months"]}


@pytest.mark.asyncio
async def test_the_summary_is_the_monthly_summary(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    await _move(client, headers, "income", ["Salario"], 900_000, "2026-09-05")
    await _move(client, headers, "expense", ["Comida"], 200_000, "2026-09-06")
    monthly = await client.get("/api/v1/me/monthly-summary?period=2026-09", headers=headers)

    body = await _overview(client, headers, "2026-09")

    assert body["summary"] == monthly.json()
    assert (body["period"], body["currency"]) == ("2026-09", monthly.json()["currency"])


@pytest.mark.asyncio
async def test_categories_add_up_to_the_expenses(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    await _move(client, headers, "expense", ["Comida", "Transporte"], 60_000, "2026-09-05")
    await _move(client, headers, "expense", ["Salud"], 40_000, "2026-09-06")

    body = await _overview(client, headers, "2026-09")

    assert [(c["name"], c["amount_minor"], c["share_bp"]) for c in body["categories"]] == [
        ("Comida", 60_000, 6_000), ("Salud", 40_000, 4_000),
    ]
    assert body["summary"]["expenses_minor"] == 100_000


@pytest.mark.asyncio
async def test_months_are_the_six_ending_in_the_period(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    await _move(client, headers, "income", ["Salario"], 500, "2025-09-30")
    await _move(client, headers, "expense", ["Comida"], 300, "2026-02-01")
    await _move(client, headers, "expense", ["Comida"], 999, "2026-03-01")

    months = (await _overview(client, headers, "2026-02"))["months"]

    assert [m["period"] for m in months] == [
        "2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02",
    ]
    assert [m["income_minor"] for m in months] == [500, 0, 0, 0, 0, 0]
    assert [m["expenses_minor"] for m in months] == [0, 0, 0, 0, 0, 300]


@pytest.mark.asyncio
async def test_savings_balance_is_as_of_each_months_end(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    await _goal(
        client, headers,
        ("deposit", 100_000, "2026-01-31"), ("withdrawal", 30_000, "2026-02-01"),
    )

    balances = _balances(await _overview(client, headers, "2026-02"))

    assert (balances["2025-12"], balances["2026-01"], balances["2026-02"]) == (0, 100_000, 70_000)


@pytest.mark.asyncio
async def test_a_used_goal_counts_only_until_it_was_used(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    goal_id = await _goal(client, headers, ("deposit", 100_000, "2026-01-10"))
    used = await client.post(
        f"/api/v1/me/savings-goals/{goal_id}/use", json={"used_on": "2026-02-10"}, headers=headers
    )
    assert used.status_code == 200

    balances = _balances(await _overview(client, headers, "2026-02"))

    assert (balances["2026-01"], balances["2026-02"]) == (100_000, 0)


@pytest.mark.asyncio
async def test_an_empty_month_is_zeros(client: AsyncClient, db_session: AsyncSession) -> None:
    headers = await _open_hub(client, db_session)

    body = await _overview(client, headers, "2026-02")

    assert (body["categories"], body["category_usage"], body["uncategorized_card_minor"]) == (
        [], [], 0,
    )
    assert body["summary"]["remaining_minor"] == 0
    assert all(b["spent_minor"] == 0 and b["limit_minor"] is None for b in body["budgets"])
    assert set(_balances(body).values()) == {0}


@pytest.mark.asyncio
async def test_usage_counts_recent_manual_movements(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    today = date.today()
    recent, old = str(today - timedelta(days=10)), str(today - timedelta(days=120))
    await _move(client, headers, "expense", ["Salud"], 1, recent)
    for _ in range(2):
        await _move(client, headers, "expense", ["Comida"], 1, recent)
    for _ in range(3):
        await _move(client, headers, "expense", ["Transporte"], 1, old)
    # A withdrawal writes a derived income row, which nobody typed.
    await _goal(client, headers, ("deposit", 10, recent), ("withdrawal", 10, recent))

    body = await _overview(client, headers, "2026-02")

    assert body["category_usage"] == [
        await _category_id(client, headers, "expense", "Comida"),
        await _category_id(client, headers, "expense", "Salud"),
    ]


@pytest.mark.asyncio
@pytest.mark.parametrize("period", ["2026-13", "septiembre", "0001-01"])
async def test_a_malformed_period_is_rejected(
    client: AsyncClient, db_session: AsyncSession, period: str
) -> None:
    headers = await _open_hub(client, db_session)
    response = await client.get(f"{URL}?period={period}", headers=headers)
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_the_overview_does_not_exist_without_access(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    admin, _, _ = await _household(client)
    await set_hub_access(db_session, "daniel@example.com", False)
    assert (await client.get(URL, headers=admin)).status_code == 404
