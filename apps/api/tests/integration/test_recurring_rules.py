"""The rules of recurring movements, through the API. Today is 20 December 2026."""

from datetime import date
from typing import Any

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.transaction import Transaction

from .test_credit_card_figures import _at
from .test_transaction_recurrence import _category, _member

RULES = "/api/v1/me/recurring-rules"
MOVEMENTS = "/api/v1/me/transactions"
UNKNOWN = "00000000-0000-7000-8000-000000000000"
Headers = dict[str, str]


@pytest.fixture(autouse=True)
def _today(monkeypatch: pytest.MonkeyPatch) -> None:
    _at(monkeypatch, date(2026, 12, 20))


async def _record(client: AsyncClient, headers: Headers, **fields: Any) -> dict[str, Any]:
    category = await _category(client, headers, "Comida", "expense")
    created = await client.post(
        MOVEMENTS,
        json={
            "kind": "expense", "category_ids": [category], "amount_minor": 900_000,
            "occurred_on": "2026-12-20", "name": "Arriendo", "is_recurring": True,
            "frequency": "monthly", **fields,
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    return created.json()


async def _rules(client: AsyncClient, headers: Headers) -> list[dict[str, Any]]:
    listed = await client.get(RULES, headers=headers)
    assert listed.status_code == 200
    return listed.json()


async def _join(client: AsyncClient, admin: Headers, email: str, role: str) -> Headers:
    invite = await client.post(
        "/api/v1/households/current/invites", json={"role_granted": role}, headers=admin
    )
    assert invite.status_code == 201, invite.text
    registered = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "correct-horse-battery", "display_name": "Otra"},
    )
    headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}
    joined = await client.post(
        "/api/v1/households/join", json={"code": invite.json()["code"]}, headers=headers
    )
    assert joined.status_code in (200, 201), joined.text
    return headers


# --- Where a rule comes from ----------------------------------------------


async def test_a_recurring_movement_creates_its_rule_and_is_its_first(
    client: AsyncClient,
) -> None:
    headers = await _member(client)
    food, rent = [await _category(client, headers, n, "expense") for n in ("Comida", "Arriendo")]

    movement = await _record(
        client, headers, category_ids=[rent, food], note="Apto 301", payment_method="nequi"
    )

    [rule] = await _rules(client, headers)
    assert rule == {
        "id": movement["recurring_rule_id"], "kind": "expense", "amount_minor": 900_000,
        "currency": "COP", "name": "Arriendo", "note": "Apto 301", "payment_method": "nequi",
        "categories": [{"id": rent, "name": "Arriendo"}, {"id": food, "name": "Comida"}],
        "frequency": "monthly", "starts_on": "2026-12-20", "next_on": "2027-01-20",
        "is_active": True,
    }
    assert movement["recurring_on"] == "2026-12-20"


@pytest.mark.parametrize(
    ("occurred_on", "frequency", "next_on"),
    [
        ("2026-08-31", "monthly", "2026-12-31"),
        ("2026-08-20", "monthly", "2026-12-20"),
        ("2026-12-05", "biweekly", "2026-12-20"),
        ("2026-12-15", "biweekly", "2026-12-30"),
        ("2027-02-10", "monthly", "2027-03-10"),
    ],
    ids=["past", "past, due today", "biweekly due today", "biweekly", "future"],
)
async def test_the_next_date_is_never_in_the_past(
    client: AsyncClient, db_session: AsyncSession, occurred_on: str, frequency: str, next_on: str
) -> None:
    headers = await _member(client)

    await _record(client, headers, occurred_on=occurred_on, frequency=frequency)

    [rule] = await _rules(client, headers)
    assert (rule["starts_on"], rule["next_on"]) == (occurred_on, next_on)
    assert len((await db_session.scalars(select(Transaction))).all()) == 1


async def test_today_is_the_households(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """At 17:00 UTC it is already the 21st in Auckland."""
    from family_api.db.models.household import Household

    headers = await _member(client)
    await db_session.execute(update(Household).values(timezone="Pacific/Auckland"))
    db_session.expire_all()

    await _record(client, headers, occurred_on="2026-11-20")

    [rule] = await _rules(client, headers)
    assert rule["next_on"] == "2027-01-20"


async def test_neither_a_single_movement_nor_once_has_a_rule(client: AsyncClient) -> None:
    headers = await _member(client)
    single = await _record(client, headers, is_recurring=False, frequency=None)
    # The web in use still offers it: it is saved as it always was.
    once = await _record(client, headers, frequency="once")
    edited = await client.patch(
        f"{MOVEMENTS}/{once['id']}",
        json={"amount_minor": 5, "is_recurring": True, "frequency": "once"}, headers=headers,
    )

    assert (once["is_recurring"], once["frequency"]) == (True, "once")
    assert (edited.status_code, edited.json()["frequency"]) == (200, "once")
    assert single["recurring_rule_id"] is once["recurring_rule_id"] is None
    assert await _rules(client, headers) == []


async def test_a_rejected_movement_leaves_no_rule(client: AsyncClient) -> None:
    headers = await _member(client)
    salary = await _category(client, headers, "Salario", "income")

    rejected = await client.post(
        MOVEMENTS,
        json={
            "kind": "expense", "category_ids": [salary], "amount_minor": 1,
            "occurred_on": "2026-12-20", "is_recurring": True, "frequency": "monthly",
        },
        headers=headers,
    )

    assert rejected.status_code == 422
    assert await _rules(client, headers) == []


async def _old_recurring(
    client: AsyncClient, session: AsyncSession, headers: Headers
) -> dict[str, Any]:
    """One saved before the rules existed: marked, and with nothing behind it."""
    movement = await _record(client, headers, occurred_on="2026-10-31")
    deleted = await client.delete(f"{RULES}/{movement['recurring_rule_id']}", headers=headers)
    assert deleted.status_code == 204
    await session.execute(update(Transaction).values(recurring_on=None))
    session.expire_all()
    return movement


async def test_an_old_one_starts_when_it_is_saved_as_recurring(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _member(client)
    movement = await _old_recurring(client, db_session, headers)
    url = f"{MOVEMENTS}/{movement['id']}"

    await client.patch(url, json={"amount_minor": 950_000}, headers=headers)
    assert await _rules(client, headers) == []

    # What the web in use sends on every edit.
    body = {"is_recurring": True, "frequency": "monthly", "name": "Arriendo nuevo"}
    saved = await client.patch(url, json=body, headers=headers)
    await client.patch(url, json=body, headers=headers)

    [rule] = await _rules(client, headers)
    assert saved.json()["recurring_rule_id"] == rule["id"]
    assert (rule["name"], rule["amount_minor"], rule["next_on"]) == (
        "Arriendo nuevo", 950_000, "2026-12-31",
    )


# --- A movement of a rule -------------------------------------------------


async def test_editing_or_deleting_a_movement_leaves_the_rule_alone(client: AsyncClient) -> None:
    headers = await _member(client)
    movement = await _record(client, headers)
    before = await _rules(client, headers)
    url = f"{MOVEMENTS}/{movement['id']}"

    edited = await client.patch(
        url,
        json={
            "amount_minor": 1, "name": "Otro", "occurred_on": "2026-12-22",
            "is_recurring": True, "frequency": "biweekly",
        },
        headers=headers,
    )
    assert edited.json()["recurring_on"] == "2026-12-20"
    assert await _rules(client, headers) == before

    await client.patch(url, json={"is_recurring": False}, headers=headers)
    assert await _rules(client, headers) == before

    assert (await client.delete(url, headers=headers)).status_code == 204
    assert await _rules(client, headers) == before


# --- Changing a rule ------------------------------------------------------


async def _change(client: AsyncClient, headers: Headers, rule: str, **changes: Any) -> Response:
    return await client.patch(f"{RULES}/{rule}", json=changes, headers=headers)


async def test_editing_a_rule_changes_only_what_is_sent(client: AsyncClient) -> None:
    headers = await _member(client)
    movement = await _record(client, headers, note="Apto 301")
    [before] = await _rules(client, headers)
    transport = await _category(client, headers, "Transporte", "expense")

    changed = await _change(
        client, headers, before["id"], amount_minor=1_000_000, name=None,
        category_ids=[transport], payment_method="bancolombia",
    )

    assert changed.status_code == 200
    assert changed.json() == {
        **before, "amount_minor": 1_000_000, "name": None, "payment_method": "bancolombia",
        "categories": [{"id": transport, "name": "Transporte"}],
    }
    assert await _rules(client, headers) == [changed.json()]
    kept = await client.get(f"{MOVEMENTS}/{movement['id']}", headers=headers)
    assert kept.json() == movement


async def test_another_frequency_never_brings_the_next_date_forward(client: AsyncClient) -> None:
    headers = await _member(client)
    rule = (await _record(client, headers, occurred_on="2026-12-15"))["recurring_rule_id"]

    more = await _change(client, headers, rule, frequency="biweekly")
    assert more.json()["next_on"] == "2027-01-15"

    await _change(client, headers, rule, next_on="2026-12-30")
    fewer = await _change(client, headers, rule, frequency="monthly")
    assert fewer.json()["next_on"] == "2026-12-30"


async def test_another_next_date_moves_the_day_of_the_rule(client: AsyncClient) -> None:
    headers = await _member(client)
    rule = (await _record(client, headers))["recurring_rule_id"]

    moved = await _change(client, headers, rule, next_on="2027-01-31")
    assert (moved.json()["starts_on"], moved.json()["next_on"]) == ("2027-01-31", "2027-01-31")

    past = await _change(client, headers, rule, next_on="2026-12-19")
    assert (past.status_code, past.json()["type"]) == (422, "next_date_in_the_past")
    assert (await _rules(client, headers))[0]["next_on"] == "2027-01-31"


@pytest.mark.parametrize(
    "changes",
    [
        {"amount_minor": 0}, {"amount_minor": None}, {"category_ids": []},
        {"category_ids": None}, {"frequency": "once"}, {"frequency": None},
        {"next_on": None}, {"payment_method": None}, {"name": "x" * 121},
    ],
)
async def test_what_a_rule_cannot_be(client: AsyncClient, changes: dict[str, Any]) -> None:
    headers = await _member(client)
    rule = (await _record(client, headers))["recurring_rule_id"]

    assert (await _change(client, headers, rule, **changes)).status_code == 422


async def test_a_rule_keeps_the_kind_of_its_categories(client: AsyncClient) -> None:
    headers = await _member(client)
    rule = (await _record(client, headers))["recurring_rule_id"]
    salary = await _category(client, headers, "Salario", "income")

    assert (await _change(client, headers, rule, category_ids=[salary])).status_code == 422
    assert (await _change(client, headers, rule, category_ids=[UNKNOWN])).status_code == 404


async def test_resuming_goes_on_from_today_without_filling(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    headers = await _member(client)
    rule = (await _record(client, headers))["recurring_rule_id"]

    for _ in range(2):
        paused = await client.post(f"{RULES}/{rule}/pause", headers=headers)
        assert (paused.status_code, paused.json()["is_active"]) == (200, False)

    # Still to come: nothing to skip.
    resumed = await client.post(f"{RULES}/{rule}/resume", headers=headers)
    assert (resumed.json()["is_active"], resumed.json()["next_on"]) == (True, "2027-01-20")

    await client.post(f"{RULES}/{rule}/pause", headers=headers)
    _at(monkeypatch, date(2027, 4, 20))
    for _ in range(2):
        resumed = await client.post(f"{RULES}/{rule}/resume", headers=headers)
        assert (resumed.json()["is_active"], resumed.json()["next_on"]) == (True, "2027-04-20")


async def test_resuming_an_active_rule_skips_nothing(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    headers = await _member(client)
    rule = (await _record(client, headers))["recurring_rule_id"]
    _at(monkeypatch, date(2027, 1, 22))

    resumed = await client.post(f"{RULES}/{rule}/resume", headers=headers)

    assert resumed.json()["next_on"] == "2027-01-20"


async def test_deleting_a_rule_keeps_its_movements(client: AsyncClient) -> None:
    headers = await _member(client)
    movement = await _record(client, headers)
    rule = movement["recurring_rule_id"]

    assert (await client.delete(f"{RULES}/{rule}", headers=headers)).status_code == 204

    assert await _rules(client, headers) == []
    kept = await client.get(f"{MOVEMENTS}/{movement['id']}", headers=headers)
    assert kept.json() == {**movement, "recurring_rule_id": None}
    assert (await client.delete(f"{RULES}/{rule}", headers=headers)).status_code == 404


async def test_the_paused_ones_are_listed_last(client: AsyncClient) -> None:
    headers = await _member(client)
    for day, name in (("2026-12-01", "Uno"), ("2026-12-19", "Dos"), ("2026-12-10", "Tres")):
        await _record(client, headers, occurred_on=day, name=name)
    first = (await _rules(client, headers))[0]
    assert first["name"] == "Uno"

    await client.post(f"{RULES}/{first['id']}/pause", headers=headers)

    assert [r["name"] for r in await _rules(client, headers)] == ["Tres", "Dos", "Uno"]


# --- Privacy --------------------------------------------------------------


@pytest.mark.parametrize("role", ["adult", "admin"])
async def test_nobody_else_sees_or_touches_a_rule(client: AsyncClient, role: str) -> None:
    owner = await _member(client)
    other = await _join(client, owner, "otra@example.com", role)
    outsider = await _member(client, "afuera@example.com")
    # Even when everyone may see every movement of the owner.
    shared = await client.put(
        "/api/v1/me/visibility",
        json=dict.fromkeys(("income", "expenses", "savings", "debts"), "public"), headers=owner,
    )
    assert shared.status_code == 200
    rule = (await _record(client, owner))["recurring_rule_id"]
    before = await _rules(client, owner)

    for headers in (other, outsider):
        assert await _rules(client, headers) == []
        answers = [
            await client.patch(f"{RULES}/{target}", json={"amount_minor": 1}, headers=headers)
            for target in (rule, UNKNOWN)
        ] + [
            await client.request(method, f"{RULES}/{target}{action}", headers=headers)
            for target in (rule, UNKNOWN)
            for method, action in (("POST", "/pause"), ("POST", "/resume"), ("DELETE", ""))
        ]
        assert {(a.status_code, a.json()["type"]) for a in answers} == {(404, "not_found")}

    assert await _rules(client, owner) == before
    assert (await client.get(RULES)).status_code == 401


async def test_what_others_see_of_a_movement_says_nothing_of_its_rule() -> None:
    from family_api.schemas.transaction import TransactionResponse

    assert not {name for name in TransactionResponse.model_fields if name.startswith("recurring")}
