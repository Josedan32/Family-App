"""What a member has to pay soon: debts, cards and recurring rules.

Today is frozen on 20 March 2030 so every date below is fixed.
"""

from datetime import UTC, date, datetime
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.credit_card import CreditCard
from family_api.db.models.user import User

from .test_budgets import _category_id, _open_hub

URL = "/api/v1/me/hub/upcoming"
TODAY = date(2030, 3, 20)


@pytest.fixture(autouse=True)
def _frozen_today(monkeypatch: pytest.MonkeyPatch) -> None:
    for module in ("routers.personal_hub", "services.recurring_start"):
        monkeypatch.setattr(f"family_api.{module}.today_in", lambda _: TODAY)


async def _items(client: AsyncClient, headers: dict) -> list[dict[str, Any]]:
    response = await client.get(URL, headers=headers)
    assert response.status_code == 200
    return response.json()["items"]


async def _expense(
    client: AsyncClient,
    headers: dict,
    amount: int,
    on: str,
    *,
    name: str | None = None,
    frequency: str | None = "monthly",
    category: str = "Entretenimiento",
) -> str:
    response = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense",
            "category_ids": [await _category_id(client, headers, "expense", category)],
            "amount_minor": amount,
            "occurred_on": on,
            "name": name,
            "is_recurring": frequency is not None,
            "frequency": frequency,
        },
        headers=headers,
    )
    assert response.status_code == 201
    return response.json()["id"]


async def _debt(client: AsyncClient, headers: dict, name: str, first_on: str) -> str:
    response = await client.post(
        "/api/v1/me/debts",
        json={
            "name": name,
            "creditor_type": "addi",
            "creditor_label": "Addi",
            "principal_minor": 300_000,
            "installments_total": 3,
            "installment_amount_minor": 100_000,
            "first_installment_on": first_on,
        },
        headers=headers,
    )
    assert response.status_code == 201
    return response.json()["id"]


async def _card_with_statement(
    client: AsyncClient, session: AsyncSession, headers: dict
) -> str:
    created = await client.post(
        "/api/v1/me/credit-cards",
        json={
            "nickname": "Nu",
            "bank_label": "Nu",
            "credit_limit_minor": 5_000_000,
            "interest_rate_monthly_pct": 2,
            "minimum_payment_pct": 5,
            "statement_cutoff_day": 15,
            "payment_due_days": 15,
        },
        headers=headers,
    )
    card_id = created.json()["id"]
    await session.execute(
        update(CreditCard)
        .where(CreditCard.id == card_id)
        .values(created_at=datetime(2030, 2, 20, 17, tzinfo=UTC))
    )
    purchase = await client.post(
        f"/api/v1/me/credit-cards/{card_id}/purchases",
        json={"description": "Mercado", "amount_minor": 200_000, "purchased_on": "2030-03-01"},
        headers=headers,
    )
    assert purchase.status_code == 201
    return card_id


@pytest.mark.asyncio
async def test_nothing_to_pay_is_an_empty_list(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)

    assert await _items(client, headers) == []


@pytest.mark.asyncio
async def test_a_debt_shows_its_next_installment(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    debt_id = await _debt(client, headers, "Celular", "2030-03-25")

    assert await _items(client, headers) == [
        {
            "kind": "debt",
            "source_id": debt_id,
            "name": "Celular",
            "due_on": "2030-03-25",
            "amount_minor": 100_000,
            "currency": "COP",
            "category": None,
            "frequency": None,
            "overdue": False,
        }
    ]


@pytest.mark.asyncio
async def test_an_old_unpaid_installment_stays_as_overdue(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    await _debt(client, headers, "Celular", "2030-01-05")

    (item,) = await _items(client, headers)

    assert (item["due_on"], item["overdue"]) == ("2030-01-05", True)


@pytest.mark.asyncio
async def test_a_card_shows_what_its_statement_left_to_pay(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    card_id = await _card_with_statement(client, db_session, headers)

    (item,) = await _items(client, headers)

    assert (item["kind"], item["source_id"], item["name"]) == ("card", card_id, "Nu")
    assert (item["due_on"], item["amount_minor"]) == ("2030-03-30", 200_000)


@pytest.mark.asyncio
async def test_a_paid_card_has_nothing_upcoming(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    card_id = await _card_with_statement(client, db_session, headers)
    paid = await client.post(
        f"/api/v1/me/credit-cards/{card_id}/payments",
        json={"amount_minor": 200_000, "paid_on": "2030-03-18"},
        headers=headers,
    )
    assert paid.status_code == 201

    assert await _items(client, headers) == []


@pytest.mark.asyncio
async def test_a_monthly_expense_is_expected_a_month_later(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    await _expense(client, headers, 30_000, "2030-02-28", name="Netflix")

    (item,) = await _items(client, headers)

    assert (item["kind"], item["name"], item["frequency"]) == ("recurring", "Netflix", "monthly")
    assert (item["due_on"], item["amount_minor"]) == ("2030-03-28", 30_000)
    assert item["category"]["name"] == "Entretenimiento"


async def _rules(client: AsyncClient, headers: dict) -> list[dict[str, Any]]:
    return (await client.get("/api/v1/me/recurring-rules", headers=headers)).json()


async def _rule_id(client: AsyncClient, headers: dict) -> str:
    (rule,) = await _rules(client, headers)
    return rule["id"]


@pytest.mark.asyncio
async def test_a_recurring_expense_points_at_its_rule(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    await _expense(client, headers, 30_000, "2030-02-28", name="Netflix")

    (item,) = await _items(client, headers)

    assert item["source_id"] == await _rule_id(client, headers)


@pytest.mark.asyncio
async def test_a_biweekly_rule_repeats_on_its_two_days(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    await _expense(client, headers, 50_000, "2030-03-15", frequency="biweekly")

    (item,) = await _items(client, headers)

    assert (item["name"], item["due_on"]) == ("Entretenimiento", "2030-03-30")


@pytest.mark.asyncio
async def test_a_paused_rule_is_not_upcoming_until_it_is_resumed(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    await _expense(client, headers, 30_000, "2030-02-28", name="Netflix")
    rule = f"/api/v1/me/recurring-rules/{await _rule_id(client, headers)}"

    await client.post(f"{rule}/pause", headers=headers)
    assert await _items(client, headers) == []

    await client.post(f"{rule}/resume", headers=headers)
    assert [i["name"] for i in await _items(client, headers)] == ["Netflix"]


@pytest.mark.asyncio
async def test_a_deleted_rule_is_not_upcoming(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    await _expense(client, headers, 30_000, "2030-02-28", name="Netflix")

    await client.delete(
        f"/api/v1/me/recurring-rules/{await _rule_id(client, headers)}", headers=headers
    )

    assert await _items(client, headers) == []


@pytest.mark.asyncio
async def test_an_edited_rule_shows_its_new_date_and_amount(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    await _expense(client, headers, 30_000, "2030-02-28", name="Netflix")

    edited = await client.patch(
        f"/api/v1/me/recurring-rules/{await _rule_id(client, headers)}",
        json={"amount_minor": 45_000, "next_on": "2030-04-02"},
        headers=headers,
    )
    assert edited.status_code == 200

    (item,) = await _items(client, headers)
    assert (item["due_on"], item["amount_minor"]) == ("2030-04-02", 45_000)


@pytest.mark.asyncio
async def test_a_recurring_income_is_nothing_to_pay(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    recorded = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "income",
            "category_ids": [await _category_id(client, headers, "income", "Salario")],
            "amount_minor": 900_000,
            "occurred_on": "2030-02-28",
            "is_recurring": True,
            "frequency": "monthly",
        },
        headers=headers,
    )
    assert recorded.status_code == 201
    assert len(await _rules(client, headers)) == 1

    assert await _items(client, headers) == []


@pytest.mark.asyncio
async def test_one_off_expenses_are_not_upcoming(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    await _expense(client, headers, 30_000, "2030-03-10", name="Cena", frequency=None)
    await _expense(client, headers, 30_000, "2030-03-10", name="Regalo", frequency="once")

    assert await _items(client, headers) == []


@pytest.mark.asyncio
async def test_items_beyond_thirty_days_wait_and_the_rest_are_sorted(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _open_hub(client, db_session)
    await _debt(client, headers, "Far", "2030-04-20")
    await _debt(client, headers, "Edge", "2030-04-19")
    await _expense(client, headers, 30_000, "2030-02-28", name="Soon")

    assert [i["name"] for i in await _items(client, headers)] == ["Soon", "Edge"]


@pytest.mark.asyncio
async def test_each_member_sees_only_their_own(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    admin = await _open_hub(client, db_session)
    await db_session.execute(update(User).values(personal_hub_enabled=True))
    login = await client.post(
        "/api/v1/auth/login",
        json={"email": "papa@example.com", "password": "correct-horse-battery"},
    )
    papa = {"Authorization": f"Bearer {login.json()['access_token']}"}
    await _debt(client, papa, "De papá", "2030-03-25")
    await _expense(client, papa, 30_000, "2030-02-28", name="Netflix de papá")

    assert await _items(client, admin) == []
