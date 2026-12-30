import base64
from datetime import date
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import HouseholdMember
from family_api.db.models.transaction import Transaction
from family_api.db.models.transaction_category import TransactionCategory
from family_api.db.models.user import User
from family_api.ids import new_id


async def _member(client: AsyncClient, email: str = "daniel@example.com") -> dict[str, str]:
    registered = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "correct-horse-battery", "display_name": "Daniel"},
    )
    headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}
    await client.post("/api/v1/households", json={"name": "Hogar"}, headers=headers)
    return headers


async def _category(client: AsyncClient, headers: dict[str, str], name: str, kind: str) -> str:
    listed = await client.get(f"/api/v1/categories?kind={kind}", headers=headers)
    return next(c["id"] for c in listed.json() if c["name"] == name)


@pytest.mark.asyncio
async def test_member_can_record_an_expense(client: AsyncClient) -> None:
    headers = await _member(client)
    category_id = await _category(client, headers, "Comida", "expense")

    response = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense",
            "category_ids": [category_id],
            "amount_minor": 15000,
            "occurred_on": "2026-09-02",
            "note": "Arroz 2kg",
        },
        headers=headers,
    )

    assert response.status_code == 201
    body = response.json()
    assert body["amount_minor"] == 15000
    assert body["currency"] == "COP"
    assert body["source"] == "manual"
    assert [c["id"] for c in body["categories"]] == [category_id]


@pytest.mark.asyncio
async def test_a_transaction_can_carry_more_than_one_category(client: AsyncClient) -> None:
    headers = await _member(client)
    comida = await _category(client, headers, "Comida", "expense")
    transporte = await _category(client, headers, "Transporte", "expense")

    response = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense",
            "category_ids": [comida, transporte],
            "amount_minor": 40000,
            "occurred_on": "2026-09-02",
        },
        headers=headers,
    )

    assert response.status_code == 201
    body = response.json()
    assert {c["id"] for c in body["categories"]} == {comida, transporte}
    assert {c["name"] for c in body["categories"]} == {"Comida", "Transporte"}


@pytest.mark.asyncio
async def test_at_least_one_category_is_required(client: AsyncClient) -> None:
    headers = await _member(client)
    response = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [],
            "amount_minor": 15000, "occurred_on": "2026-09-02",
        },
        headers=headers,
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_every_category_must_match_the_transaction_kind(client: AsyncClient) -> None:
    """INV-D-04, extended: no category in the set may mismatch the kind."""
    headers = await _member(client)
    comida = await _category(client, headers, "Comida", "expense")
    salario = await _category(client, headers, "Salario", "income")

    response = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [comida, salario],
            "amount_minor": 15000, "occurred_on": "2026-09-02",
        },
        headers=headers,
    )

    assert response.status_code == 422


@pytest.mark.asyncio
async def test_editing_replaces_the_whole_category_set(client: AsyncClient) -> None:
    headers = await _member(client)
    comida = await _category(client, headers, "Comida", "expense")
    transporte = await _category(client, headers, "Transporte", "expense")
    created = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [comida],
            "amount_minor": 15000, "occurred_on": "2026-09-02",
        },
        headers=headers,
    )
    transaction_id = created.json()["id"]

    patched = await client.patch(
        f"/api/v1/me/transactions/{transaction_id}",
        json={"category_ids": [transporte]},
        headers=headers,
    )

    assert patched.status_code == 200
    assert [c["id"] for c in patched.json()["categories"]] == [transporte]


@pytest.mark.asyncio
async def test_filtering_by_category_matches_any_of_the_transactions_categories(
    client: AsyncClient,
) -> None:
    headers = await _member(client)
    comida = await _category(client, headers, "Comida", "expense")
    transporte = await _category(client, headers, "Transporte", "expense")
    await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [comida, transporte],
            "amount_minor": 40000, "occurred_on": "2026-09-02",
        },
        headers=headers,
    )
    await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [comida],
            "amount_minor": 10000, "occurred_on": "2026-09-03",
        },
        headers=headers,
    )

    response = await client.get(
        f"/api/v1/me/transactions?kind=expense&period=2026-09&category_id={transporte}",
        headers=headers,
    )

    assert response.status_code == 200
    items = response.json()["items"]
    assert len(items) == 1
    assert items[0]["amount_minor"] == 40000


@pytest.mark.asyncio
async def test_the_period_total_never_double_counts_a_multi_category_transaction(
    client: AsyncClient,
) -> None:
    headers = await _member(client)
    comida = await _category(client, headers, "Comida", "expense")
    transporte = await _category(client, headers, "Transporte", "expense")
    await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [comida, transporte],
            "amount_minor": 40000, "occurred_on": "2026-09-02",
        },
        headers=headers,
    )

    response = await client.get(
        "/api/v1/me/transactions?kind=expense&period=2026-09", headers=headers
    )

    assert sum(item["amount_minor"] for item in response.json()["items"]) == 40000


@pytest.mark.asyncio
async def test_deleting_a_transaction_removes_its_category_links(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _member(client)
    category_id = await _category(client, headers, "Comida", "expense")
    created = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [category_id],
            "amount_minor": 15000, "occurred_on": "2026-09-02",
        },
        headers=headers,
    )
    transaction_id = created.json()["id"]

    await client.delete(f"/api/v1/me/transactions/{transaction_id}", headers=headers)

    remaining = (
        await db_session.scalars(
            select(TransactionCategory).where(
                TransactionCategory.transaction_id == transaction_id
            )
        )
    ).all()
    assert remaining == []


@pytest.mark.asyncio
async def test_expense_name_is_optional_and_persisted(client: AsyncClient) -> None:
    headers = await _member(client)
    category_id = await _category(client, headers, "Comida", "expense")

    response = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense",
            "category_ids": [category_id],
            "amount_minor": 15000,
            "occurred_on": "2026-09-02",
            "name": "Mercado de la semana",
        },
        headers=headers,
    )

    assert response.status_code == 201
    body = response.json()
    assert body["name"] == "Mercado de la semana"

    listed = await client.get(
        "/api/v1/me/transactions?kind=expense&period=2026-09", headers=headers
    )
    assert listed.json()["items"][0]["name"] == "Mercado de la semana"


@pytest.mark.asyncio
async def test_expense_without_a_name_returns_null(client: AsyncClient) -> None:
    headers = await _member(client)
    category_id = await _category(client, headers, "Comida", "expense")

    response = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [category_id],
            "amount_minor": 15000, "occurred_on": "2026-09-02",
        },
        headers=headers,
    )

    assert response.json()["name"] is None


@pytest.mark.asyncio
async def test_amounts_must_be_positive(client: AsyncClient) -> None:
    """L-08: direction lives in `kind`, never in a sign."""
    headers = await _member(client)
    category_id = await _category(client, headers, "Comida", "expense")

    for amount in (0, -15000):
        response = await client.post(
            "/api/v1/me/transactions",
            json={
                "kind": "expense", "category_ids": [category_id],
                "amount_minor": amount, "occurred_on": "2026-09-02",
            },
            headers=headers,
        )
        assert response.status_code == 422


@pytest.mark.asyncio
async def test_category_kind_must_match_transaction_kind(client: AsyncClient) -> None:
    """INV-D-04."""
    headers = await _member(client)
    salario = await _category(client, headers, "Salario", "income")

    response = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [salario],
            "amount_minor": 15000, "occurred_on": "2026-09-02",
        },
        headers=headers,
    )

    assert response.status_code == 422


@pytest.mark.asyncio
async def test_transactions_are_listed_for_a_period(client: AsyncClient) -> None:
    headers = await _member(client)
    category_id = await _category(client, headers, "Comida", "expense")
    for day, amount in (("2026-09-02", 15000), ("2026-08-15", 99000)):
        await client.post(
            "/api/v1/me/transactions",
            json={
                "kind": "expense", "category_ids": [category_id],
                "amount_minor": amount, "occurred_on": day,
            },
            headers=headers,
        )

    response = await client.get(
        "/api/v1/me/transactions?kind=expense&period=2026-09", headers=headers
    )

    assert response.status_code == 200
    body = response.json()
    assert len(body["items"]) == 1
    assert body["items"][0]["amount_minor"] == 15000


@pytest.mark.asyncio
async def test_member_can_edit_and_delete_their_own_transaction(
    client: AsyncClient,
) -> None:
    headers = await _member(client)
    category_id = await _category(client, headers, "Comida", "expense")
    created = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [category_id],
            "amount_minor": 15000, "occurred_on": "2026-09-02",
        },
        headers=headers,
    )
    transaction_id = created.json()["id"]

    patched = await client.patch(
        f"/api/v1/me/transactions/{transaction_id}",
        json={"amount_minor": 18000},
        headers=headers,
    )
    assert patched.status_code == 200
    assert patched.json()["amount_minor"] == 18000

    deleted = await client.delete(
        f"/api/v1/me/transactions/{transaction_id}", headers=headers
    )
    assert deleted.status_code == 204


@pytest.mark.asyncio
async def test_a_member_cannot_touch_another_members_transaction(
    client: AsyncClient,
) -> None:
    """FR-M2-04: nobody edits another member's ledger, admin included."""
    daniel = await _member(client, "daniel@example.com")
    category_id = await _category(client, daniel, "Comida", "expense")
    created = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": "expense", "category_ids": [category_id],
            "amount_minor": 15000, "occurred_on": "2026-09-02",
        },
        headers=daniel,
    )
    transaction_id = created.json()["id"]

    invite = await client.post(
        "/api/v1/households/current/invites",
        json={"role_granted": "adult"},
        headers=daniel,
    )
    registered = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "papa@example.com",
            "password": "correct-horse-battery",
            "display_name": "Papá",
        },
    )
    papa = {"Authorization": f"Bearer {registered.json()['access_token']}"}
    await client.post(
        "/api/v1/households/join", json={"code": invite.json()["code"]}, headers=papa
    )

    response = await client.patch(
        f"/api/v1/me/transactions/{transaction_id}",
        json={"amount_minor": 1},
        headers=papa,
    )

    assert response.status_code == 404


async def _fill(
    session: AsyncSession,
    category_id: str,
    count: int,
    *,
    kind: str = "expense",
    month: int = 9,
    email: str = "daniel@example.com",
) -> list[str]:
    """`count` movements over five days, so most of them share their date."""
    member = await session.scalar(
        select(HouseholdMember)
        .join(User, User.id == HouseholdMember.user_id)
        .where(User.email == email)
    )
    assert member is not None
    rows = [
        Transaction(
            id=new_id(), household_id=member.household_id, member_id=member.id, kind=kind,
            category_id=UUID(category_id), amount_minor=1_000 + i,
            occurred_on=date(2026, month, 1 + i % 5), source="manual",
            is_recurring=False, payment_method="cash",
        )
        for i in range(count)
    ]
    session.add_all(rows)
    await session.flush()
    session.add_all(
        TransactionCategory(
            id=new_id(), household_id=member.household_id,
            transaction_id=row.id, category_id=row.category_id,
        )
        for row in rows
    )
    await session.flush()
    newest_first = sorted(rows, key=lambda r: (r.occurred_on, r.id), reverse=True)
    return [str(row.id) for row in newest_first]


async def _page(
    client: AsyncClient, headers: dict[str, str], cursor: str | None = None, **params: object
) -> tuple[list[str], str | None]:
    query = {"period": "2026-09", "limit": 200, **params}
    if cursor is not None:
        query["cursor"] = cursor
    response = await client.get("/api/v1/me/transactions", params=query, headers=headers)
    assert response.status_code == 200
    body = response.json()
    return [item["id"] for item in body["items"]], body["next_cursor"]


async def _pages(
    client: AsyncClient, headers: dict[str, str], **params: object
) -> list[list[str]]:
    ids, cursor = await _page(client, headers, **params)
    pages = [ids]
    while cursor is not None:
        ids, cursor = await _page(client, headers, cursor, **params)
        pages.append(ids)
    return pages


@pytest.mark.asyncio
async def test_a_long_month_arrives_in_pages(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _member(client)
    expected = await _fill(db_session, await _category(client, headers, "Comida", "expense"), 450)

    pages = await _pages(client, headers)

    assert [len(page) for page in pages] == [200, 200, 50]
    assert [movement for page in pages for movement in page] == expected


@pytest.mark.asyncio
async def test_a_page_that_is_exactly_full_is_the_last(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _member(client)
    await _fill(db_session, await _category(client, headers, "Comida", "expense"), 200)

    ids, cursor = await _page(client, headers)

    assert (len(ids), cursor) == (200, None)


@pytest.mark.asyncio
async def test_filters_apply_to_every_page(client: AsyncClient, db_session: AsyncSession) -> None:
    headers = await _member(client)
    comida = await _category(client, headers, "Comida", "expense")
    salud = await _category(client, headers, "Salud", "expense")
    salario = await _category(client, headers, "Salario", "income")
    food = await _fill(db_session, comida, 25)
    await _fill(db_session, salud, 25)
    earned = await _fill(db_session, salario, 25, kind="income")
    august = await _fill(db_session, comida, 25, month=8)

    by_category = await _pages(client, headers, kind="expense", category_id=comida, limit=10)
    by_kind = await _pages(client, headers, kind="income", limit=10)
    by_period = await _pages(client, headers, period="2026-08", limit=10)

    assert [len(page) for page in by_category] == [10, 10, 5]
    assert sum(by_category, []) == food
    assert sum(by_kind, []) == earned
    assert sum(by_period, []) == august


@pytest.mark.asyncio
async def test_deleting_the_last_of_a_page_does_not_break_the_next(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _member(client)
    expected = await _fill(db_session, await _category(client, headers, "Comida", "expense"), 30)
    first, cursor = await _page(client, headers, limit=10)

    deleted = await client.delete(f"/api/v1/me/transactions/{first[-1]}", headers=headers)
    second, _ = await _page(client, headers, cursor, limit=10)

    assert deleted.status_code == 204
    assert second == expected[10:20]


@pytest.mark.asyncio
async def test_another_persons_cursor_only_reaches_your_own(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    daniel = await _member(client)
    ana = await _member(client, "ana@example.com")
    await _fill(db_session, await _category(client, daniel, "Comida", "expense"), 30)
    own = await _fill(
        db_session, await _category(client, ana, "Comida", "expense"), 30, email="ana@example.com"
    )
    _, cursor = await _page(client, daniel, limit=10)

    ids, _ = await _page(client, ana, cursor)

    assert ids
    assert set(ids) < set(own)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "cursor",
    [
        "",
        "no-es-un-cursor",
        "ñ",
        base64.urlsafe_b64encode(b"2026-09-31|" + b"0" * 36).decode(),
        base64.urlsafe_b64encode(b"2026-09-05").decode(),
    ],
)
async def test_a_malformed_cursor_is_rejected(client: AsyncClient, cursor: str) -> None:
    headers = await _member(client)

    response = await client.get(
        "/api/v1/me/transactions", params={"cursor": cursor}, headers=headers
    )

    assert response.status_code == 422


@pytest.mark.asyncio
async def test_any_movement_of_a_busy_day_can_be_edited(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers = await _member(client)
    comida = await _category(client, headers, "Comida", "expense")
    # Five days, 60 movements each.
    oldest_of_its_day = (await _fill(db_session, comida, 300))[59]

    response = await client.patch(
        f"/api/v1/me/transactions/{oldest_of_its_day}", json={"amount_minor": 777}, headers=headers
    )

    assert response.status_code == 200
    body = response.json()
    assert (body["id"], body["amount_minor"]) == (oldest_of_its_day, 777)
    assert [c["name"] for c in body["categories"]] == ["Comida"]
