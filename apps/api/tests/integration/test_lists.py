"""Lists: what a member wants to buy, watch or do. Private to each member."""

from datetime import date
from typing import Any
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import HouseholdMember
from family_api.db.models.lists import ListItem, MemberList
from family_api.ids import new_id
from family_api.services import lists as lists_service

from .test_personal_hub_access import _joined, _register, set_hub_access

LISTS = "/api/v1/me/hub/lists"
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
        LISTS, json={"name": "Compras", "kind": "buy", "icon": "cart", **body}, headers=headers
    )


async def _list(client: AsyncClient, headers: Headers, **body: Any) -> dict[str, Any]:
    created = await _post(client, headers, **body)
    assert created.status_code == 201, created.text
    return created.json()


async def _post_items(client: AsyncClient, headers: Headers, list_id: str, *items: Any) -> Any:
    return await client.post(
        f"{LISTS}/{list_id}/items", json={"items": list(items)}, headers=headers
    )


async def _item(client: AsyncClient, headers: Headers, list_id: str, **body: Any) -> Any:
    added = await _post_items(client, headers, list_id, {"name": "Lámpara", **body})
    assert added.status_code == 201, added.text
    return added.json()[0]


async def _patch(
    client: AsyncClient, headers: Headers, list_id: str, item_id: str, **body: Any
) -> Any:
    return await client.patch(f"{LISTS}/{list_id}/items/{item_id}", json=body, headers=headers)


async def _lists(
    client: AsyncClient, headers: Headers, *leave_out: str
) -> list[dict[str, Any]]:
    found = await client.get(LISTS, params={"except": leave_out}, headers=headers)
    assert found.status_code == 200
    return found.json()


async def _expense(client: AsyncClient, headers: Headers, kind: str = "expense") -> str:
    categories = (await client.get(f"/api/v1/categories?kind={kind}", headers=headers)).json()
    created = await client.post(
        "/api/v1/me/transactions",
        json={
            "kind": kind, "category_ids": [categories[0]["id"]], "amount_minor": 89_000,
            "occurred_on": date.today().isoformat(), "name": "Lámpara",
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    return created.json()["id"]


async def _card_purchase(client: AsyncClient, headers: Headers) -> str:
    card = await client.post(
        "/api/v1/me/credit-cards",
        json={
            "nickname": "Visa", "bank_label": "Banco", "credit_limit_minor": 1_000_000,
            "interest_rate_monthly_pct": 2, "minimum_payment_pct": 5,
            "statement_cutoff_day": 10, "payment_due_days": 15,
        },
        headers=headers,
    )
    assert card.status_code == 201, card.text
    bought = await client.post(
        f"/api/v1/me/credit-cards/{card.json()['id']}/purchases",
        json={
            "description": "Lámpara", "amount_minor": 89_000,
            "purchased_on": date.today().isoformat(),
        },
        headers=headers,
    )
    assert bought.status_code == 201, bought.text
    return bought.json()["id"]


@pytest.mark.asyncio
async def test_a_list_comes_back_with_its_things(client, daniel) -> None:
    assert await _lists(client, daniel) == []

    first = await _list(client, daniel, name="  Compras ")
    second = await _list(client, daniel, name="Libros", kind="watch", icon="book")
    assert first == {
        "id": first["id"], "name": "Compras", "kind": "buy", "icon": "cart",
        "currency": "COP", "to_buy_minor": 0, "groups": [], "items": [],
    }
    item = await _item(
        client, daniel, first["id"], group_name="Habitación", price_minor=89_000,
        priority="high", url="https://tienda.example/lampara", note="La blanca",
    )
    assert item == {
        "id": item["id"], "name": "Lámpara", "group_name": "Habitación", "price_minor": 89_000,
        "priority": "high", "url": "https://tienda.example/lampara", "note": "La blanca",
        "status": "todo", "done_at": None, "transaction_id": None, "card_purchase_id": None,
    }
    groups = [{"name": "Habitación", "todo_minor": 89_000, "done_minor": 0}]
    assert await _lists(client, daniel) == [
        {**first, "to_buy_minor": 89_000, "groups": groups, "items": [item]}, second,
    ]


@pytest.mark.asyncio
async def test_the_totals_are_worked_out_here(client, daniel, ana) -> None:
    mine = await _list(client, daniel)
    added = await _post_items(
        client, daniel, mine["id"],
        {"name": "a", "group_name": "Baño", "price_minor": 9_007_199_254_740_991},
        {"name": "b", "group_name": "Baño", "price_minor": 7, "status": "done"},
        {"name": "c", "group_name": "Baño"},
        {"name": "d", "price_minor": 20}, {"name": "e", "price_minor": 1},
    )
    a, *_, e = (item["id"] for item in added.json())

    [whole] = await _lists(client, daniel)
    assert whole["to_buy_minor"] == 9_007_199_254_741_012
    assert whole["groups"] == [
        {"name": "Baño", "todo_minor": 9_007_199_254_740_991, "done_minor": 7},
        {"name": None, "todo_minor": 21, "done_minor": 0},
    ]
    # What the screen is about to delete is in neither the list nor the totals.
    [without] = await _lists(client, daniel, a, e)
    assert [item["name"] for item in without["items"]] == ["b", "c", "d"]
    assert without["to_buy_minor"] == 20
    # It deletes nothing, and someone else's id changes nothing.
    assert await _lists(client, daniel) == [whole]
    assert await _lists(client, ana, a) == []


@pytest.mark.asyncio
async def test_what_is_pasted_keeps_its_order_above_what_was_there(client, daniel) -> None:
    mine = await _list(client, daniel)
    await _item(client, daniel, mine["id"], name="Antes")
    names = [f"Cosa {n}" for n in range(62)]

    added = await _post_items(client, daniel, mine["id"], *({"name": name} for name in names))

    assert [item["name"] for item in added.json()] == names
    [found] = await _lists(client, daniel)
    assert [item["name"] for item in found["items"]] == [*names, "Antes"]


@pytest.mark.asyncio
@pytest.mark.parametrize("body", [
    {"name": ""}, {"name": "   "}, {"name": "x" * 61}, {"name": None}, {"name": "a\x00"},
    {"kind": "market"}, {"kind": None}, {"icon": ""}, {"icon": "x" * 31}, {"icon": "no vale"},
])
async def test_a_list_that_does_not_make_sense_is_refused(client, daniel, body) -> None:
    assert (await _post(client, daniel, **body)).status_code == 422
    assert await _lists(client, daniel) == []


BAD_ITEMS = [
    {"name": ""}, {"name": "x" * 201}, {"name": None}, {"group_name": "x" * 61},
    {"group_name": " "}, {"price_minor": 0}, {"price_minor": -1}, {"price_minor": 1.5},
    {"price_minor": 2**53}, {"priority": "urgent"}, {"url": "javascript:alert(1)"},
    {"url": "ftp://x.example"}, {"url": "https://"}, {"url": "https://a b"},
    {"url": "https://" + "x" * 1993}, {"note": "x" * 501}, {"status": "gone"}, {"status": None},
    {"status": "doing"},
]


@pytest.mark.asyncio
@pytest.mark.parametrize("body", BAD_ITEMS)
async def test_a_thing_that_does_not_make_sense_is_refused(client, daniel, body) -> None:
    mine = await _list(client, daniel)
    kept = await _item(client, daniel, mine["id"])

    # One that is wrong leaves out the whole paste.
    refused = await _post_items(
        client, daniel, mine["id"], {"name": "Bien"}, {"name": "Mal", **body}
    )
    assert refused.status_code == 422, refused.text
    assert (await _patch(client, daniel, mine["id"], kept["id"], **body)).status_code == 422
    assert (await _lists(client, daniel))[0]["items"] == [kept]


@pytest.mark.asyncio
async def test_a_call_brings_from_1_to_200_things(client, daniel) -> None:
    mine = await _list(client, daniel)

    for count, status in ((0, 422), (201, 422), (200, 201)):
        items = [{"name": "x" * 200}] * count
        answer = await _post_items(client, daniel, mine["id"], *items)
        assert answer.status_code == status


@pytest.mark.asyncio
async def test_each_kind_takes_only_its_own_fields(client, daniel) -> None:
    spent = await _expense(client, daniel)
    allowed = {
        "buy": [{"price_minor": 5}, {"priority": "low"}, {"transaction_id": spent}],
        "watch": [{"status": "doing"}],
        "plain": [],
    }
    for kind in allowed:
        mine = await _list(client, daniel, kind=kind)
        item = await _item(client, daniel, mine["id"])
        for body in (body for bodies in allowed.values() for body in bodies):
            answer = await _patch(client, daniel, mine["id"], item["id"], **body)
            if body in allowed[kind]:
                assert answer.status_code == 200, answer.text
            else:
                assert (answer.status_code, answer.json()["type"]) == (422, "not_for_this_list")


@pytest.mark.asyncio
async def test_an_edit_changes_only_what_is_sent_and_null_clears(client, daniel) -> None:
    mine = await _list(client, daniel)
    item = await _item(client, daniel, mine["id"], price_minor=5, note="Azul", group_name="Baño")

    edited = await _patch(
        client, daniel, mine["id"], item["id"], name="Toalla", note=None, price_minor=None
    )

    assert edited.json() == {**item, "name": "Toalla", "note": None, "price_minor": None}


@pytest.mark.asyncio
async def test_done_says_when_and_going_back_forgets_it(client, daniel) -> None:
    mine = await _list(client, daniel)
    item = await _item(client, daniel, mine["id"])

    done = (await _patch(client, daniel, mine["id"], item["id"], status="done")).json()
    assert done["status"] == "done" and done["done_at"]
    again = (await _patch(client, daniel, mine["id"], item["id"], status="done")).json()
    assert again["done_at"] == done["done_at"]
    back = (await _patch(client, daniel, mine["id"], item["id"], status="todo")).json()
    assert (back["status"], back["done_at"]) == ("todo", None)


@pytest.mark.asyncio
async def test_a_list_changes_name_and_icon_but_not_kind(client, daniel) -> None:
    mine = await _list(client, daniel)
    item = await _item(client, daniel, mine["id"])
    one = f"{LISTS}/{mine['id']}"

    edited = await client.patch(
        one, json={"name": "Casa", "icon": "gift", "kind": "plain"}, headers=daniel
    )

    groups = [{"name": None, "todo_minor": 0, "done_minor": 0}]
    assert edited.json() == {
        **mine, "name": "Casa", "icon": "gift", "groups": groups, "items": [item],
    }
    for body in ({"name": None}, {"name": " "}, {"icon": None}):
        assert (await client.patch(one, json=body, headers=daniel)).status_code == 422


@pytest.mark.asyncio
async def test_deleting_a_list_takes_its_things_and_no_others(
    client, daniel, db_session: AsyncSession
) -> None:
    gone, kept = await _list(client, daniel), await _list(client, daniel, name="Otra")
    for one in (gone, kept):
        await _item(client, daniel, one["id"])

    for status in (204, 404):
        answer = await client.delete(f"{LISTS}/{gone['id']}", headers=daniel)
        assert answer.status_code == status

    assert [one["id"] for one in await _lists(client, daniel)] == [kept["id"]]
    assert await db_session.scalar(select(func.count()).select_from(ListItem)) == 1


@pytest.mark.asyncio
async def test_a_thing_is_deleted_once_and_only_through_its_list(client, daniel) -> None:
    mine, other = await _list(client, daniel), await _list(client, daniel, name="Otra")
    item = await _item(client, daniel, mine["id"])

    assert (await _patch(client, daniel, other["id"], item["id"], name="x")).status_code == 404
    for list_id, status in ((other["id"], 404), (mine["id"], 204), (mine["id"], 404)):
        answer = await client.delete(f"{LISTS}/{list_id}/items/{item['id']}", headers=daniel)
        assert answer.status_code == status


@pytest.mark.asyncio
async def test_a_thing_remembers_its_expense_until_it_is_deleted(client, daniel) -> None:
    mine = await _list(client, daniel)
    item = await _item(client, daniel, mine["id"], status="done")
    spent, bought = await _expense(client, daniel), await _card_purchase(client, daniel)

    linked = await _patch(client, daniel, mine["id"], item["id"], transaction_id=spent)
    assert (linked.json()["transaction_id"], linked.json()["card_purchase_id"]) == (spent, None)
    deleted = await client.delete(f"/api/v1/me/transactions/{spent}", headers=daniel)
    assert deleted.status_code == 204
    assert (await _lists(client, daniel))[0]["items"] == [item]

    # One takes the place of the other: it was paid once.
    spent = await _expense(client, daniel)
    await _patch(client, daniel, mine["id"], item["id"], transaction_id=spent)
    linked = await _patch(client, daniel, mine["id"], item["id"], card_purchase_id=bought)
    assert (linked.json()["transaction_id"], linked.json()["card_purchase_id"]) == (None, bought)
    both = {"transaction_id": spent, "card_purchase_id": bought}
    assert (await _patch(client, daniel, mine["id"], item["id"], **both)).status_code == 422


@pytest.mark.asyncio
async def test_only_an_expense_of_ones_own_is_linked(client, daniel, ana) -> None:
    mine = await _list(client, daniel)
    item = await _item(client, daniel, mine["id"])

    for body in (
        {"transaction_id": await _expense(client, ana)},
        {"card_purchase_id": await _card_purchase(client, ana)},
        {"transaction_id": await _expense(client, daniel, "income")},
        {"transaction_id": str(uuid4())}, {"card_purchase_id": str(uuid4())},
    ):
        answer = await _patch(client, daniel, mine["id"], item["id"], **body)
        assert (answer.status_code, answer.json()["type"]) == (404, "not_found")
    assert (await _lists(client, daniel))[0]["items"] == [item]


@pytest.mark.asyncio
async def test_no_role_opens_the_lists_of_another_member(client, daniel, ana) -> None:
    # Both are administrators.
    mine, theirs = await _list(client, daniel), await _list(client, ana, name="De Ana")
    item = await _item(client, daniel, mine["id"])

    assert await _lists(client, ana) == [theirs]
    for list_id, item_id in ((mine["id"], item["id"]), (str(uuid4()), str(uuid4()))):
        one = f"{LISTS}/{list_id}"
        for answer in (
            await client.patch(one, json={"name": "x"}, headers=ana),
            await client.delete(one, headers=ana),
            await _post_items(client, ana, list_id, {"name": "x"}),
            await _patch(client, ana, list_id, item_id, name="x"),
            await client.delete(f"{one}/items/{item_id}", headers=ana),
            # Nor through a list of their own.
            await _patch(client, ana, theirs["id"], item_id, name="x"),
            await client.delete(f"{LISTS}/{theirs['id']}/items/{item_id}", headers=ana),
        ):
            assert (answer.status_code, answer.json()["type"]) == (404, "not_found")
    assert (await _lists(client, daniel))[0]["items"] == [item]


@pytest.mark.asyncio
async def test_a_closed_hub_closes_every_list_route(client, daniel, db_session) -> None:
    mine = await _list(client, daniel)
    item = await _item(client, daniel, mine["id"])
    await set_hub_access(db_session, "daniel@example.com", False)

    one = f"{LISTS}/{mine['id']}"
    assert [
        (await client.get(LISTS, headers=daniel)).status_code,
        (await _post(client, daniel)).status_code,
        (await client.patch(one, json={"name": "x"}, headers=daniel)).status_code,
        (await client.delete(one, headers=daniel)).status_code,
        (await _post_items(client, daniel, mine["id"], {"name": "x"})).status_code,
        (await _patch(client, daniel, mine["id"], item["id"], name="x")).status_code,
        (await client.delete(f"{one}/items/{item['id']}", headers=daniel)).status_code,
    ] == [404] * 7


@pytest.mark.asyncio
async def test_there_is_a_limit_of_lists_and_of_things(client, daniel, ana, monkeypatch) -> None:
    assert (lists_service.MAX_LISTS, lists_service.MAX_ITEMS) == (100, 1000)
    monkeypatch.setattr(lists_service, "MAX_LISTS", 2)
    monkeypatch.setattr(lists_service, "MAX_ITEMS", 3)
    await _list(client, ana)
    first, second = await _list(client, daniel), await _list(client, daniel)

    refused = await _post(client, daniel)
    assert (refused.status_code, refused.json()["type"]) == (422, "too_many_lists")

    await _item(client, daniel, second["id"])
    await _post_items(client, daniel, first["id"], {"name": "1"}, {"name": "2"})
    refused = await _post_items(client, daniel, first["id"], {"name": "3"}, {"name": "4"})
    assert (refused.status_code, refused.json()["type"]) == (422, "too_many_items")
    await _item(client, daniel, first["id"])
    assert [len(one["items"]) for one in await _lists(client, daniel)] == [3, 1]


@pytest.mark.asyncio
@pytest.mark.parametrize(("fields", "constraint"), [
    ({"name": " "}, "ck_list_item_name"),
    ({"group_name": " "}, "ck_list_item_group"),
    ({"price_minor": 0}, "ck_list_item_price"),
    ({"url": "javascript:x"}, "ck_list_item_url"),
    ({"status": "done"}, "ck_list_item_done"),
    ({"done_at": func.now()}, "ck_list_item_done"),
    ({"transaction_id": uuid4(), "card_purchase_id": uuid4()}, "ck_list_item_one_expense"),
])
async def test_the_database_holds_the_rules_too(
    client, daniel, db_session: AsyncSession, fields, constraint
) -> None:
    mine = await _list(client, daniel)

    with pytest.raises(IntegrityError, match=constraint):
        async with db_session.begin_nested():
            db_session.add(
                ListItem(id=new_id(), list_id=UUID(mine["id"]), **{"name": "x", **fields})
            )


@pytest.mark.asyncio
async def test_lists_go_with_the_member(client, daniel, db_session: AsyncSession) -> None:
    await _item(client, daniel, (await _list(client, daniel))["id"])
    member_id = await db_session.scalar(select(HouseholdMember.id))

    await db_session.execute(delete(HouseholdMember).where(HouseholdMember.id == member_id))

    for model in (MemberList, ListItem):
        assert await db_session.scalar(select(func.count()).select_from(model)) == 0
