"""The plan over HTTP. Every figure is invented."""

from collections.abc import AsyncIterator
from datetime import date
from typing import Any

import pytest
import pytest_asyncio
from httpx import AsyncClient, Response

from family_api import periods

from .test_dashboard import _household

PLAN = "/api/v1/me/hub/plan"
JAN = "2027-01"
TODAY = date(2027, 1, 8)


class Api:
    def __init__(
        self, client: AsyncClient, headers: dict[str, str], categories: dict[str, str]
    ) -> None:
        self.client, self.headers, self.categories = client, headers, categories

    async def call(self, method: str, path: str, json: Any = None) -> Response:
        url = path if path.startswith("/api") else PLAN + path
        return await self.client.request(method, url, json=json, headers=self.headers)

    async def ok(self, method: str, path: str, json: Any = None) -> Any:
        response = await self.call(method, path, json)
        assert response.status_code < 300, response.text
        return response.json() if response.content else None

    def draft(self, kind: str, name: str, amount: int, **fields: Any) -> dict[str, Any]:
        needs = {"income": "Salario", "bill": "Casa", "spend": "Comida"}.get(kind)
        return {
            "kind": kind, "name": name, "amount_minor": amount,
            "category_id": self.categories[needs] if needs else None, **fields,
        }

    async def start(self, *lines: dict[str, Any]) -> Any:
        return await self.ok("POST", "/start", {"period": JAN, "lines": list(lines)})

    async def month(self, period: str = JAN) -> Any:
        return await self.ok("GET", f"?period={period}")

    async def line(self, name: str, period: str = JAN) -> Any:
        sections = (await self.month(period))["sections"]
        [found] = [x for s in sections for x in s["lines"] if x["name"] == name]
        return found


@pytest_asyncio.fixture
async def people(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[tuple[Api, Api]]:
    monkeypatch.setattr(periods, "today_in", lambda _: TODAY)
    monkeypatch.setattr("family_api.routers.plan.today_in", lambda _: TODAY)
    monkeypatch.setattr("family_api.services.recurring_start.today_in", lambda _: TODAY)
    admin, papa, _ = await _household(client)
    rows = (await client.get("/api/v1/categories", headers=admin)).json()
    categories = {c["name"]: c["id"] for c in rows}
    yield Api(client, admin, categories), Api(client, papa, categories)


@pytest.mark.asyncio
async def test_without_a_plan_the_month_is_empty(people: tuple[Api, Api]) -> None:
    me, _ = people
    month = await me.month()
    assert (month["starts_month"], month["sections"]) == (None, [])


@pytest.mark.asyncio
async def test_a_plan_starts_and_repeats(people: tuple[Api, Api]) -> None:
    me, _ = people
    plan = await me.start(
        me.draft("income", "Sueldo", 2_000_000, due_day=30, counts_next_month=True),
        me.draft("bill", "Arriendo", 800_000, due_day=10),
        me.draft("spend", "Mercado", 400_000),
        me.draft("save", "Ahorro", 100_000),
    )
    assert plan["left_minor"] == 700_000
    assert [s["kind"] for s in plan["sections"]] == ["income", "bill", "debt", "spend", "save"]
    assert (await me.month("2028-06"))["left_minor"] == 700_000
    assert (await me.month("2026-12"))["starts_month"] == JAN

    salary = await me.line("Sueldo")
    assert (salary["due_on"], salary["counts_next_month"]) == ("2026-12-30", True)
    assert salary["category"]["name"] == "Salario"

    again = await me.call("POST", "/start", {"period": JAN, "lines": []})
    assert (again.status_code, again.json()["type"]) == (409, "plan_exists")


@pytest.mark.asyncio
async def test_a_draft_is_worked_out_by_the_server(people: tuple[Api, Api]) -> None:
    me, _ = people
    await me.ok(
        "POST", "/api/v1/me/debts",
        {
            "name": "Moto", "creditor_type": "bank", "creditor_label": "Banco",
            "principal_minor": 900_000, "installments_total": 3,
            "installment_amount_minor": 300_000, "first_installment_on": "2027-01-20",
        },
    )
    preview = await me.ok(
        "POST", "/preview",
        {"period": JAN, "income_minor": 1_000_000, "out_minor": [250_000, 50_000]},
    )
    assert preview == {"left_minor": 400_000, "debts_minor": 300_000, "currency": "COP"}


@pytest.mark.asyncio
async def test_paying_a_bill_records_the_movement_in_its_line(people: tuple[Api, Api]) -> None:
    me, _ = people
    await me.start(me.draft("bill", "Arriendo", 800_000, due_day=10))
    rent = await me.line("Arriendo")
    paid = await me.ok(
        "POST", "/api/v1/me/transactions",
        {
            "kind": "expense", "category_ids": [me.categories["Casa"]], "name": "Arriendo",
            "amount_minor": 780_000, "occurred_on": "2027-01-08",
            "plan_line_id": rent["source_id"], "plan_month": JAN,
        },
    )
    assert paid["plan_line"] == {"id": rent["source_id"], "name": "Arriendo"}
    assert paid["plan_month"] == JAN

    rent = await me.line("Arriendo")
    assert (rent["done"], rent["real_minor"], rent["done_on"]) == (True, 780_000, "2027-01-08")
    assert rent["movements"][0]["payment_method"] == "cash"

    await me.ok("DELETE", f"/api/v1/me/transactions/{paid['id']}")
    assert not (await me.line("Arriendo"))["done"]


@pytest.mark.asyncio
async def test_a_bill_paid_by_card_is_done(people: tuple[Api, Api]) -> None:
    me, _ = people
    await me.start(me.draft("bill", "Arriendo", 800_000, due_day=10))
    rent = await me.line("Arriendo")
    card = await me.ok(
        "POST", "/api/v1/me/credit-cards",
        {
            "nickname": "Visa", "bank_label": "Banco", "credit_limit_minor": 5_000_000,
            "interest_rate_monthly_pct": 2, "minimum_payment_pct": 5,
            "statement_cutoff_day": 15, "payment_due_days": 15,
        },
    )
    purchases = f"/api/v1/me/credit-cards/{card['id']}/purchases"
    body = {
        "description": "Arriendo", "category_id": me.categories["Casa"],
        "amount_minor": 800_000, "purchased_on": "2027-01-08",
        "plan_line_id": rent["source_id"], "plan_month": JAN,
    }
    in_installments = await me.call("POST", purchases, {**body, "installments_total": 3})
    assert in_installments.json()["type"] == "purchase_not_planned"
    await me.ok("POST", purchases, body)

    rent = await me.line("Arriendo")
    assert (rent["done"], rent["movements"][0]["payment_method"]) == (True, "card")


@pytest.mark.asyncio
async def test_the_member_places_what_was_left_out(people: tuple[Api, Api]) -> None:
    me, papa = people
    await me.start(me.draft("spend", "Mercado", 400_000))
    movement = await me.ok(
        "POST", "/api/v1/me/transactions",
        {
            "kind": "expense", "category_ids": [me.categories["Ropa"]],
            "amount_minor": 30_000, "occurred_on": "2027-01-05",
        },
    )
    [loose] = (await me.month())["unplanned"]
    assert (loose["id"], loose["category"]["name"]) == (movement["id"], "Ropa")

    food = (await me.line("Mercado"))["source_id"]
    path = f"/movements/transaction/{movement['id']}"
    body = {"plan_line_id": food, "period": JAN}
    assert (await papa.call("PUT", path, body)).status_code == 404
    await me.ok("PUT", path, body)
    assert (await me.month())["unplanned"] == []
    assert (await me.line("Mercado"))["real_minor"] == 30_000


@pytest.mark.asyncio
async def test_an_edit_keeps_or_drops_the_place(people: tuple[Api, Api]) -> None:
    me, _ = people
    sub = await me.ok(
        "POST", "/subcategories", {"category_id": me.categories["Comida"], "name": "Mercado"}
    )
    await me.start(me.draft("spend", "Comer", 400_000, ends_month=JAN))
    line = (await me.line("Comer"))["source_id"]
    movement = await me.ok(
        "POST", "/api/v1/me/transactions",
        {
            "kind": "expense", "category_ids": [me.categories["Comida"]],
            "amount_minor": 30_000, "occurred_on": "2027-01-05",
            "plan_line_id": line, "subcategory_id": sub["id"],
        },
    )
    path = f"/api/v1/me/transactions/{movement['id']}"
    assert movement["subcategory"] == {"id": sub["id"], "name": "Mercado"}

    same = await me.ok("PATCH", path, {"amount_minor": 31_000})
    assert same["plan_line"]["id"] == line
    other = await me.ok("PATCH", path, {"category_ids": [me.categories["Ropa"]]})
    assert (other["subcategory"], other["plan_line"]["id"]) == (None, line)
    # The line does not reach February.
    moved = await me.ok("PATCH", path, {"occurred_on": "2027-02-05"})
    assert (moved["plan_line"], moved["plan_month"]) == (None, None)


@pytest.mark.asyncio
async def test_a_subcategory_hangs_from_its_category(people: tuple[Api, Api]) -> None:
    me, papa = people
    body = {"category_id": me.categories["Comida"], "name": " Domicilios "}
    sub = await me.ok("POST", "/subcategories", body)
    assert sub["name"] == "Domicilios"
    twice = await me.call("POST", "/subcategories", {**body, "name": "domicilios"})
    assert twice.json()["type"] == "duplicate_subcategory"
    wrong = await me.call(
        "POST", "/api/v1/me/transactions",
        {
            "kind": "expense", "category_ids": [me.categories["Ropa"]],
            "amount_minor": 1_000, "occurred_on": "2027-01-05", "subcategory_id": sub["id"],
        },
    )
    assert wrong.json()["type"] == "subcategory_mismatch"

    # Private: another member neither sees it nor is stopped by it.
    assert await papa.ok("GET", "/subcategories") == []
    await papa.ok("POST", "/subcategories", body)
    path = f"/subcategories/{sub['id']}"
    assert (await papa.call("PATCH", path, {"name": "X"})).status_code == 404
    assert (await papa.call("DELETE", path)).status_code == 404
    assert (await me.ok("PATCH", path, {"name": "A domicilio"}))["name"] == "A domicilio"
    await me.ok("DELETE", path)
    assert await me.ok("GET", "/subcategories") == []


@pytest.mark.asyncio
async def test_sections_are_renamed_ordered_and_never_lost(people: tuple[Api, Api]) -> None:
    me, papa = people
    plan = await me.start(me.draft("bill", "Arriendo", 800_000))
    sections = [{"id": s["id"], "name": s["name"], "kind": s["kind"]} for s in plan["sections"]]
    sections[0], sections[1] = sections[1], {**sections[0], "name": "Lo que llega"}
    pets = {"name": "Mascotas", "kind": "spend"}
    saved = await me.ok("PUT", "/sections", {"sections": [*sections, pets]})
    assert [s["name"] for s in saved] == [
        "Fijos", "Lo que llega", "Deudas", "Vives y disfrutas", "Ahorro", "Mascotas",
    ]
    assert len(await me.ok("PUT", "/sections", {"sections": sections})) == 5

    missing = await me.call("PUT", "/sections", {"sections": sections[1:]})
    assert missing.json()["type"] == "last_section"
    bills = {"name": "Otros pagos", "kind": "bill"}
    in_use = await me.call("PUT", "/sections", {"sections": [*sections[1:], bills]})
    assert in_use.json()["type"] == "section_in_use"
    assert (await papa.call("PUT", "/sections", {"sections": sections})).status_code == 404


@pytest.mark.asyncio
async def test_lines_are_added_changed_and_removed(people: tuple[Api, Api]) -> None:
    me, papa = people
    plan = await me.start(me.draft("bill", "Arriendo", 800_000))
    section = {s["kind"]: s["id"] for s in plan["sections"]}
    body = {
        "name": "Internet", "amount_minor": 80_000, "due_day": 12,
        "category_id": me.categories["Casa"],
    }
    added = await me.ok(
        "POST", "/lines", {**body, "section_id": section["bill"], "starts_month": JAN}
    )
    path = f"/lines/{added['id']}"
    change = {**body, "amount_minor": 90_000, "period": "2027-02", "scope": "only"}
    assert (await papa.call("PUT", path, change)).status_code == 404
    await me.ok("PUT", path, change)
    february = await me.line("Internet", "2027-02")
    assert (february["planned_minor"], february["ends_month"]) == (90_000, "2027-02")
    assert (await me.line("Internet", "2027-03"))["planned_minor"] == 80_000

    assert (await papa.call("DELETE", f"{path}?period={JAN}")).status_code == 404
    await me.ok("DELETE", f"{path}?period={JAN}")
    for section_ in (await me.month())["sections"]:
        assert "Internet" not in [line["name"] for line in section_["lines"]]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("kind", "fields", "status", "slug"),
    [
        ("debt", {}, 422, "debt_section"),
        ("bill", {"category_id": None}, 422, "plan_category_required"),
        ("bill", {"amount_minor": 0}, 422, None),
        ("bill", {"due_day": 32}, 422, None),
        ("bill", {"ends_month": "2026-12"}, 422, "plan_months"),
        ("bill", {"ends_month": "2027-02", "months": [6]}, 422, "plan_months"),
        ("bill", {"months": [13]}, 422, None),
        ("bill", {"name": "   "}, 422, None),
        ("bill", {"category_id": "01900000-0000-7000-8000-000000000000"}, 404, "not_found"),
        ("income", {"category_id": "Casa"}, 422, None),
    ],
)
async def test_a_line_that_makes_no_sense_is_refused(
    people: tuple[Api, Api], kind: str, fields: dict[str, Any], status: int, slug: str | None
) -> None:
    me, _ = people
    sections = (await me.start(me.draft("save", "Ahorro", 1_000)))["sections"]
    [section] = [s["id"] for s in sections if s["kind"] == kind]
    if fields.get("category_id") == "Casa":
        fields = {"category_id": me.categories["Casa"]}
    refused = await me.call(
        "POST", "/lines",
        {
            "section_id": section, "starts_month": JAN, "name": "X", "amount_minor": 1_000,
            "category_id": me.categories["Casa"], **fields,
        },
    )
    assert refused.status_code == status
    if slug:
        assert refused.json()["type"] == slug


@pytest.mark.asyncio
async def test_a_repeated_payment_moves_into_the_plan(people: tuple[Api, Api]) -> None:
    me, _ = people
    movement = await me.ok(
        "POST", "/api/v1/me/transactions",
        {
            "kind": "expense", "category_ids": [me.categories["Casa"]], "name": "Arriendo",
            "amount_minor": 800_000, "occurred_on": "2027-01-05",
            "is_recurring": True, "frequency": "monthly",
        },
    )
    rule = movement["recurring_rule_id"]
    await me.start(me.draft("bill", "Arriendo", 800_000, due_day=5, recurring_rule_id=rule))

    assert (await me.line("Arriendo"))["done"]
    [stopped] = await me.ok("GET", "/api/v1/me/recurring-rules")
    assert stopped["is_active"] is False


@pytest.mark.asyncio
async def test_another_member_never_learns_of_the_plan(people: tuple[Api, Api]) -> None:
    me, papa = people
    household = await papa.ok("GET", "/api/v1/households/current")
    [mine] = [m["id"] for m in household["members"] if m["display_name"] == "Daniel"]
    await me.start(me.draft("spend", "Secreto", 400_000))
    line = (await me.line("Secreto"))["source_id"]
    await me.ok(
        "POST", "/api/v1/me/transactions",
        {
            "kind": "expense", "category_ids": [me.categories["Comida"]],
            "amount_minor": 30_000, "occurred_on": "2027-01-05", "plan_line_id": line,
        },
    )
    everything = dict.fromkeys(("income", "expenses", "savings", "debts"), "public")
    await me.ok("PUT", "/api/v1/me/visibility", everything)

    seen = await papa.ok("GET", f"/api/v1/members/{mine}/expenses?period={JAN}")
    assert len(seen["items"]) == 1
    assert not {"plan_line", "plan_month", "subcategory"} & seen["items"][0].keys()
    assert (await papa.month())["sections"] == []
    stolen = await papa.call(
        "POST", "/api/v1/me/transactions",
        {
            "kind": "expense", "category_ids": [me.categories["Comida"]],
            "amount_minor": 1_000, "occurred_on": "2027-01-05", "plan_line_id": line,
        },
    )
    assert stolen.status_code == 404


@pytest.mark.asyncio
async def test_a_line_warns_instead_of_its_category(
    people: tuple[Api, Api], monkeypatch: pytest.MonkeyPatch
) -> None:
    me, _ = people
    monkeypatch.setattr("family_api.services.notices.today_in", lambda _: TODAY)
    food = me.categories["Comida"]
    await me.ok("PUT", f"/api/v1/me/hub/budgets/{food}", {"amount_minor": 50_000})
    await me.ok(
        "POST", "/api/v1/me/transactions",
        {
            "kind": "expense", "category_ids": [food], "amount_minor": 90_000,
            "occurred_on": "2027-01-05",
        },
    )

    async def notices() -> list[tuple[str, str, str]]:
        found = await me.ok("GET", "/api/v1/me/hub/notices")
        return [(n["kind"], n["state"], n["name"]) for n in found["notices"]]

    assert await notices() == [("budget", "exceeded", "Comida")]
    await me.start(me.draft("spend", "Mercado", 100_000))
    assert await notices() == [("budget", "near", "Mercado")]
