"""What a Colombian card bills: plans, advances, fees and the bank's figures.

One card throughout: 2 % a month, cut-off on the 15th, limit date on the 30th,
opened on 1 December 2025 with a limit of 5.000.000.
"""

from datetime import UTC, date, datetime
from typing import Any

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api import periods
from family_api.db.models.credit_card import CreditCard, CreditCardPurchase, CreditCardStatement

CREATED = datetime(2025, 12, 1, 17, tzinfo=UTC)
CARDS = "/api/v1/me/credit-cards"
CARD = {
    "nickname": "Principal", "bank_label": "Banco", "credit_limit_minor": 5_000_000,
    "interest_rate_monthly_pct": 2, "minimum_payment_pct": 5,
    "statement_cutoff_day": 15, "payment_due_days": 15,
}
CALCULATED = (
    "opening_balance_minor", "purchases_total_minor", "installments_due_minor",
    "interest_charged_minor", "fees_total_minor", "payments_total_minor",
    "closing_balance_minor", "minimum_payment_minor", "credit_balance_minor", "payment_due_on",
)


async def _register(client: AsyncClient, email: str) -> dict[str, str]:
    registered = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "correct-horse-battery", "display_name": "Daniel"},
    )
    headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}
    await client.post("/api/v1/households", json={"name": "Hogar"}, headers=headers)
    return headers


class Owner:
    """The owner's card, and the day the app believes it is."""

    def __init__(
        self, client: AsyncClient, session: AsyncSession, headers: dict[str, str],
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        self.client, self.session, self.headers = client, session, headers
        self.monkeypatch = monkeypatch
        self.card_id = ""

    @property
    def url(self) -> str:
        return f"{CARDS}/{self.card_id}"

    def at(self, day: date) -> None:
        noon = datetime(day.year, day.month, day.day, 17, tzinfo=UTC)

        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):  # type: ignore[no-untyped-def]
                return noon.astimezone(tz)

        self.monkeypatch.setattr(periods, "datetime", Clock)

    async def open_card(self, **settings: Any) -> None:
        self.at(date(2025, 12, 10))
        created = await self.client.post(CARDS, json={**CARD, **settings}, headers=self.headers)
        assert created.status_code == 201, created.text
        self.card_id = created.json()["id"]
        await self.session.execute(
            update(CreditCard).where(CreditCard.id == self.card_id).values(created_at=CREATED)
        )
        self.session.expire_all()

    async def send(self, method: str, path: str = "", **body: Any) -> Response:
        return await self.client.request(
            method, f"{self.url}{path}", json=body or None, headers=self.headers
        )

    async def buy(self, amount: int, on: date, **extra: Any) -> dict[str, Any]:
        response = await self.send(
            "POST", "/purchases", description="Compra", amount_minor=amount,
            purchased_on=on.isoformat(), **extra,
        )
        assert response.status_code == 201, response.text
        return dict(response.json())

    async def pay(self, amount: int, on: date, **extra: Any) -> dict[str, Any]:
        self.at(on)
        response = await self.send(
            "POST", "/payments", amount_minor=amount, paid_on=on.isoformat(), **extra
        )
        assert response.status_code == 201, response.text
        return dict(response.json())

    async def set(self, **settings: Any) -> dict[str, Any]:
        response = await self.send("PATCH", **settings)
        assert response.status_code == 200, response.text
        return dict(response.json())

    async def read(self, day: date | None = None) -> dict[str, Any]:
        if day:
            self.at(day)
        response = await self.send("GET")
        assert response.status_code == 200, response.text
        return dict(response.json())

    async def statement(self, day: date) -> dict[str, Any]:
        return dict((await self.read(day))["latest_statement"])

    async def quote(self, amount: int, on: date, **extra: Any) -> dict[str, Any]:
        response = await self.client.post(
            f"{CARDS}/quote",
            json={
                "card_id": self.card_id, "amount_minor": amount,
                "purchased_on": on.isoformat(), **extra,
            },
            headers=self.headers,
        )
        assert response.status_code == 200, response.text
        return dict(response.json())

    async def confirm(self, minimum: int, total: int, due_on: date) -> dict[str, Any]:
        latest = (await self.read())["latest_statement"]
        response = await self.send(
            "PUT", f"/statements/{latest['id']}/bank-figures", minimum_payment_minor=minimum,
            total_payment_minor=total, payment_due_on=due_on.isoformat(),
        )
        assert response.status_code == 200, response.text
        return dict(response.json())


@pytest.fixture
async def owner(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> Owner:
    return Owner(
        client, db_session, await _register(client, "daniel@example.com"), monkeypatch
    )


async def _third_installment_billed(owner: Owner) -> dict[str, Any]:
    """The card on 16 February: 500.000 in one installment, the third one of a
    1.200.000 plan and a 30.000 management fee, with everything before paid."""
    await owner.open_card(management_fee_minor=30_000)
    await owner.buy(1_200_000, date(2025, 12, 10), installments_total=12)
    await owner.pay(130_000, date(2025, 12, 20))
    await owner.pay(152_000, date(2026, 1, 20))
    await owner.buy(500_000, date(2026, 1, 20))
    return await owner.read(date(2026, 2, 16))


@pytest.mark.asyncio
async def test_a_quote_lists_every_installment_and_saves_nothing(
    owner: Owner, db_session: AsyncSession
) -> None:
    await owner.open_card()

    quote = await owner.quote(1_200_000, date(2025, 12, 10), installments_total=12)

    lines = quote["installments"]
    assert [x["total_minor"] for x in lines[:3]] == [100_000, 122_000, 120_000]
    assert [x["interest_minor"] for x in lines[:3]] == [0, 22_000, 20_000]
    assert {x["capital_minor"] for x in lines} == {100_000}
    assert [x["due_on"] for x in lines[:3]] == ["2025-12-15", "2026-01-15", "2026-02-15"]
    assert [x["number"] for x in lines] == list(range(1, 13))
    assert quote["total_interest_minor"] == 132_000
    assert quote["total_minor"] == 1_332_000
    for table in (CreditCardPurchase, CreditCardStatement):
        assert await db_session.scalar(select(func.count()).select_from(table)) == 0


@pytest.mark.asyncio
async def test_what_is_billed_matches_the_quote(owner: Owner) -> None:
    await owner.open_card()
    quote = await owner.quote(1_000_000, date(2025, 12, 10), installments_total=3)
    assert [x["capital_minor"] for x in quote["installments"]] == [333_333, 333_333, 333_334]

    purchase = await owner.buy(1_000_000, date(2025, 12, 10), installments_total=3)
    assert purchase["installment_amount_minor"] == 333_333
    assert purchase["first_installment_on"] == "2025-12-15"
    assert purchase["monthly_rate_pct"] == 2
    assert (purchase["remaining_minor"], purchase["installments_billed"]) == (1_000_000, 0)

    left = [666_667, 333_334, 0]
    days = (date(2025, 12, 16), date(2026, 1, 16), date(2026, 2, 16))
    for number, (line, day) in enumerate(zip(quote["installments"], days, strict=True), 1):
        card = await owner.read(day)
        statement = card["latest_statement"]
        assert statement["installments_due_minor"] == line["capital_minor"]
        assert statement["interest_charged_minor"] == line["interest_minor"]
        assert statement["closing_balance_minor"] == line["total_minor"]
        assert card["deferred_minor"] == left[number - 1]
        assert card["purchases"][0]["remaining_minor"] == left[number - 1]
        assert card["purchases"][0]["installments_billed"] == number
        await owner.pay(line["total_minor"], day)
    assert (await owner.statement(date(2026, 3, 16)))["closing_balance_minor"] == 0


@pytest.mark.asyncio
async def test_the_minimum_is_everything_billed(owner: Owner) -> None:
    await _third_installment_billed(owner)

    on_the_cutoff = await owner.read(date(2026, 2, 15))
    assert on_the_cutoff["total_debt_minor"] == 1_550_000

    card = await owner.read(date(2026, 2, 16))
    statement = card["latest_statement"]
    assert statement["purchases_total_minor"] == 500_000
    assert statement["installments_due_minor"] == 100_000
    assert statement["interest_charged_minor"] == 20_000
    assert statement["fees_total_minor"] == 30_000
    assert statement["minimum_payment_minor"] == statement["closing_balance_minor"] == 650_000
    assert card["outstanding_minor"] == card["remaining_minimum_minor"] == 650_000
    assert card["total_debt_minor"] == 1_550_000


@pytest.mark.asyncio
async def test_total_debt_and_the_open_cycle_on_the_cutoff_day(owner: Owner) -> None:
    """The cut-off day is still open, and what falls on it already counts."""
    await owner.open_card(management_fee_minor=30_000)
    await owner.buy(1_200_000, date(2025, 12, 10), installments_total=12)
    await owner.pay(130_000, date(2025, 12, 20))
    await owner.pay(152_000, date(2026, 1, 20))
    await owner.buy(500_000, date(2026, 1, 20))

    before = await owner.read(date(2026, 2, 14))
    assert before["current_cycle_balance_minor"] == 500_000
    assert before["deferred_minor"] == 1_000_000
    assert before["total_debt_minor"] == 1_500_000
    assert before["next_cutoff_on"] == "2026-02-15"
    assert before["next_statement_minor"] == 650_000

    cutoff = await owner.read(date(2026, 2, 15))
    assert cutoff["current_cycle_balance_minor"] == 650_000
    assert cutoff["deferred_minor"] == 900_000
    assert cutoff["total_debt_minor"] == 1_550_000
    assert cutoff["next_statement_minor"] == 650_000


@pytest.mark.asyncio
async def test_an_advance_pays_interest_from_its_first_day(owner: Owner) -> None:
    await owner.open_card()
    quote = await owner.quote(
        600_000, date(2025, 12, 20), kind="advance", installments_total=12
    )
    assert quote["installments"][0] == {
        "number": 1, "due_on": "2026-01-15", "capital_minor": 50_000,
        "interest_minor": 10_400, "total_minor": 60_400,
    }

    owner.at(date(2025, 12, 20))
    advance = await owner.buy(
        600_000, date(2025, 12, 20), kind="advance", installments_total=12
    )
    assert advance["kind"] == "advance"
    january = await owner.statement(date(2026, 1, 16))
    assert january["interest_charged_minor"] == 10_400
    assert january["installments_due_minor"] == 50_000


@pytest.mark.asyncio
async def test_the_rate_is_copied_when_the_purchase_is_recorded(owner: Owner) -> None:
    await owner.open_card(advance_rate_monthly_pct=3)
    owner.at(date(2025, 12, 20))
    advance = await owner.buy(600_000, date(2025, 12, 20), kind="advance")
    plan = await owner.buy(1_200_000, date(2025, 12, 20), installments_total=12)
    assert (advance["monthly_rate_pct"], plan["monthly_rate_pct"]) == (3, 2)

    await owner.set(interest_rate_monthly_pct=9, advance_rate_monthly_pct=9)

    january = await owner.statement(date(2026, 1, 16))
    assert january["interest_charged_minor"] == 15_600  # 600.000 x 3 % x 26/30
    await owner.pay(january["closing_balance_minor"], date(2026, 1, 20))
    february = await owner.statement(date(2026, 2, 16))
    assert february["interest_charged_minor"] == 22_000


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("settings", "purchase", "interest"),
    [
        ({}, {}, 0),
        ({}, {"installments_total": 1}, 0),
        ({"interest_from_purchase": True}, {}, 10_400),
        ({"interest_from_purchase": True}, {"installments_total": 6}, 10_400),
        ({}, {"kind": "advance"}, 10_400),
        ({}, {"kind": "opening"}, 0),
        ({}, {"kind": "opening", "installments_total": 6}, 12_000),
        ({"interest_from_purchase": True}, {"kind": "opening"}, 0),
        ({"interest_from_purchase": True}, {"kind": "charge"}, 0),
    ],
    ids=[
        "one", "explicit-one", "one-from-purchase", "plan-from-purchase", "advance",
        "opening", "opening-plan", "opening-from-purchase", "charge",
    ],
)
async def test_the_interest_of_the_first_statement(
    owner: Owner, settings: dict[str, Any], purchase: dict[str, Any], interest: int
) -> None:
    await owner.open_card(**settings)
    owner.at(date(2025, 12, 20))
    await owner.buy(600_000, date(2025, 12, 20), **purchase)

    january = await owner.statement(date(2026, 1, 16))

    assert january["interest_charged_minor"] == interest
    billed = 100_000 if purchase.get("installments_total") == 6 else 600_000
    assert january["closing_balance_minor"] == billed + interest
    is_charge = purchase.get("kind") == "charge"
    assert january["fees_total_minor"] == (600_000 if is_charge else 0)


@pytest.mark.asyncio
async def test_unpaid_interest_adds_to_the_interest_of_the_installments(owner: Owner) -> None:
    await owner.open_card()
    await owner.buy(1_200_000, date(2025, 12, 10), installments_total=12)

    january = await owner.statement(date(2026, 1, 16))

    # 22.000 of the plan and 2 % of the 100.000 left unpaid.
    assert january["interest_charged_minor"] == 24_000
    assert january["closing_balance_minor"] == 100_000 + 100_000 + 24_000


@pytest.mark.asyncio
async def test_a_plan_sent_with_its_three_fields_bills_as_before(owner: Owner) -> None:
    """What the current web sends, and every purchase before this version."""
    await owner.open_card()
    purchase = await owner.buy(
        1_200_000, date(2025, 12, 10), installments_total=12,
        installment_amount_minor=112_000, first_installment_on="2025-12-15",
    )
    assert purchase["monthly_rate_pct"] is None
    assert purchase["installment_amount_minor"] == 112_000

    for day in (date(2025, 12, 16), date(2026, 1, 16), date(2026, 2, 16)):
        statement = await owner.statement(day)
        assert statement["installments_due_minor"] == 112_000
        assert statement["interest_charged_minor"] == 0
        await owner.pay(112_000, day)
    card = await owner.read()
    assert card["deferred_minor"] == 900_000
    assert card["purchases"][0]["remaining_minor"] == 900_000
    assert card["purchases"][0]["installments_billed"] == 3


@pytest.mark.asyncio
async def test_overpaying_lowers_the_next_statement(owner: Owner) -> None:
    await owner.open_card()
    await owner.buy(1_000_000, date(2025, 12, 10))
    await owner.read(date(2025, 12, 16))
    paid = await owner.pay(1_300_000, date(2025, 12, 20))
    assert paid["total_debt_minor"] == 0
    assert paid["available_minor"] == 5_000_000

    january = await owner.statement(date(2026, 1, 16))
    assert january["closing_balance_minor"] == 0
    assert january["credit_balance_minor"] == 300_000

    owner.at(date(2026, 1, 20))
    await owner.buy(500_000, date(2026, 1, 20))
    card = await owner.read()
    assert card["current_cycle_balance_minor"] == 200_000
    assert card["next_statement_minor"] == 200_000

    february = await owner.statement(date(2026, 2, 16))
    assert february["closing_balance_minor"] == 200_000
    assert february["credit_balance_minor"] == 0
    assert february["interest_charged_minor"] == 0


@pytest.mark.asyncio
async def test_settling_everything_leaves_nothing_to_bill(owner: Owner) -> None:
    await owner.open_card()
    await owner.buy(1_200_000, date(2025, 12, 10), installments_total=12)
    owner.at(date(2025, 12, 18))
    await owner.buy(300_000, date(2025, 12, 18))
    await owner.buy(200_000, date(2025, 12, 18), kind="advance")
    before = await owner.read(date(2025, 12, 20))
    assert before["total_debt_minor"] == 1_700_000

    low = await owner.send(
        "POST", "/payments", amount_minor=1_699_999, paid_on="2025-12-20", settles_all=True
    )
    assert (low.status_code, low.json()["type"]) == (409, "payoff_amount_too_low")
    assert await owner.read() == before

    paid = await owner.pay(1_700_000, date(2025, 12, 20), settles_all=True)
    for figure in (
        "outstanding_minor", "remaining_minimum_minor", "current_cycle_balance_minor",
        "deferred_minor", "total_debt_minor", "next_statement_minor",
    ):
        assert paid[figure] == 0, figure
    assert paid["available_minor"] == 5_000_000
    settled = await owner.read()
    assert {p["remaining_minor"] for p in settled["purchases"]} == {0}

    deleted = await owner.send("DELETE", f"/payments/{settled['payments'][0]['id']}")
    assert deleted.status_code == 204
    assert await owner.read() == before

    await owner.pay(1_700_000, date(2025, 12, 20), settles_all=True)
    january = await owner.statement(date(2026, 1, 16))
    assert january["installments_due_minor"] == 1_100_000
    assert january["interest_charged_minor"] == 0
    assert january["closing_balance_minor"] == january["credit_balance_minor"] == 0
    february = await owner.statement(date(2026, 2, 16))
    assert february["installments_due_minor"] == 0
    assert february["closing_balance_minor"] == 0


@pytest.mark.asyncio
async def test_settling_on_the_cutoff_day_pays_that_days_interest(owner: Owner) -> None:
    await owner.open_card()
    await owner.buy(1_200_000, date(2025, 12, 10), installments_total=12)
    await owner.pay(100_000, date(2025, 12, 20))
    debt = (await owner.read(date(2026, 1, 15)))["total_debt_minor"]
    assert debt == 1_122_000

    paid = await owner.pay(debt, date(2026, 1, 15), settles_all=True)

    assert paid["total_debt_minor"] == 0
    january = await owner.statement(date(2026, 1, 16))
    assert january["interest_charged_minor"] == 22_000
    assert january["closing_balance_minor"] == january["credit_balance_minor"] == 0


@pytest.mark.asyncio
async def test_settling_a_plan_of_the_previous_version(owner: Owner) -> None:
    await owner.open_card()
    await owner.buy(
        1_200_000, date(2025, 12, 10), installments_total=12,
        installment_amount_minor=112_000, first_installment_on="2025-12-15",
    )
    debt = (await owner.read(date(2025, 12, 20)))["total_debt_minor"]
    assert debt == 112_000 + 1_100_000

    paid = await owner.pay(debt, date(2025, 12, 20), settles_all=True)

    assert paid["total_debt_minor"] == 0
    for day in (date(2026, 1, 16), date(2026, 2, 16)):
        statement = await owner.statement(day)
        assert statement["closing_balance_minor"] == statement["credit_balance_minor"] == 0


@pytest.mark.asyncio
async def test_the_banks_figures_replace_what_is_left_to_pay(owner: Owner) -> None:
    calculated = (await _third_installment_billed(owner))["latest_statement"]

    # Everything owed according to the bank, one day later than calculated.
    card = await owner.confirm(662_000, 1_562_000, date(2026, 3, 3))

    assert card["outstanding_minor"] == card["remaining_minimum_minor"] == 662_000
    assert card["payment_due_on"] == "2026-03-03"
    statement = card["latest_statement"]
    assert {k: statement[k] for k in CALCULATED} == {k: calculated[k] for k in CALCULATED}
    assert statement["confirmed_minimum_minor"] == 662_000
    assert statement["confirmed_total_minor"] == 1_562_000
    assert statement["confirmed_due_on"] == "2026-03-03"
    assert statement["confirmed_at"] is not None

    # Paid on the bank's date, so only the fourth installment has interest.
    paid = await owner.pay(662_000, date(2026, 3, 3))
    assert paid["outstanding_minor"] == 0
    march = await owner.statement(date(2026, 3, 16))
    assert march["opening_balance_minor"] == 662_000
    assert march["interest_charged_minor"] == 18_000
    assert march["closing_balance_minor"] == 100_000 + 18_000 + 30_000


@pytest.mark.asyncio
async def test_with_a_percentage_minimum_the_banks_total_leaves_out_future_capital(
    owner: Owner,
) -> None:
    await owner.open_card(minimum_method="percentage")
    await owner.buy(1_200_000, date(2025, 12, 10), installments_total=12)
    await owner.buy(300_000, date(2025, 12, 10))
    card = await owner.read(date(2025, 12, 16))
    assert card["outstanding_minor"] == 400_000
    assert card["remaining_minimum_minor"] == 115_000  # 100.000 + 5 % of 300.000

    card = await owner.confirm(120_000, 1_510_000, date(2025, 12, 30))

    assert card["outstanding_minor"] == 410_000
    assert card["remaining_minimum_minor"] == 120_000
    # A purchase of the next cycle was not in the bank's total.
    owner.at(date(2025, 12, 18))
    await owner.buy(600_000, date(2025, 12, 18), installments_total=6)
    assert (await owner.read())["outstanding_minor"] == 410_000
    january = await owner.statement(date(2026, 1, 16))
    assert january["opening_balance_minor"] == 410_000


@pytest.mark.asyncio
async def test_only_the_latest_statement_takes_the_banks_figures(owner: Owner) -> None:
    await owner.open_card()
    first = await owner.statement(date(2025, 12, 16))
    owner.at(date(2026, 1, 16))  # nobody has read the card since January closed
    body = {
        "minimum_payment_minor": 1, "total_payment_minor": 1, "payment_due_on": "2026-01-30",
    }

    late = await owner.send("PUT", f"/statements/{first['id']}/bank-figures", **body)
    assert (late.status_code, late.json()["type"]) == (409, "statement_not_latest")
    unknown = await owner.send("PUT", f"/statements/{owner.card_id}/bank-figures", **body)
    assert unknown.status_code == 404


@pytest.mark.asyncio
async def test_a_cutoff_on_the_31st_follows_the_length_of_each_month(owner: Owner) -> None:
    await owner.open_card(statement_cutoff_day=31)
    owner.at(date(2026, 1, 10))
    quote = await owner.quote(300_000, date(2026, 1, 10), installments_total=4)
    assert [x["due_on"] for x in quote["installments"]] == [
        "2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30",
    ]
    await owner.buy(300_000, date(2026, 2, 10), installments_total=3)

    statements = (await owner.read(date(2026, 5, 1)))["statements"]

    assert [(s["cycle_ends_on"], s["installments_due_minor"]) for s in reversed(statements)] == [
        ("2025-12-31", 0), ("2026-01-31", 0), ("2026-02-28", 100_000),
        ("2026-03-31", 100_000), ("2026-04-30", 100_000),
    ]


@pytest.mark.asyncio
async def test_editing_a_card_closes_past_cycles_with_its_old_terms(owner: Owner) -> None:
    await owner.open_card()
    await owner.buy(1_000_000, date(2025, 12, 10))
    owner.at(date(2026, 1, 16))  # both cycles closed, neither generated yet

    card = await owner.set(
        nickname="Viajes", bank_label="Otro", credit_limit_minor=6_000_000,
        interest_rate_monthly_pct=3, advance_rate_monthly_pct=4, payment_due_days=10,
        minimum_method="percentage", management_fee_minor=10_000, interest_from_purchase=True,
    )

    assert card["latest_statement"]["interest_charged_minor"] == 20_000
    assert card["latest_statement"]["fees_total_minor"] == 0
    assert card["latest_statement"]["minimum_payment_minor"] == 1_020_000
    assert (card["nickname"], card["bank_label"]) == ("Viajes", "Otro")
    assert (card["credit_limit_minor"], card["payment_due_days"]) == (6_000_000, 10)
    assert (card["interest_rate_monthly_pct"], card["advance_rate_monthly_pct"]) == (3, 4)
    assert (card["minimum_method"], card["interest_from_purchase"]) == ("percentage", True)
    february = await owner.statement(date(2026, 2, 16))
    assert february["interest_charged_minor"] == 30_000
    assert february["fees_total_minor"] == 10_000
    assert february["payment_due_on"] == "2026-02-25"

    cleared = await owner.set(advance_rate_monthly_pct=None, management_fee_minor=None)
    assert cleared["advance_rate_monthly_pct"] is cleared["management_fee_minor"] is None
    assert cleared["nickname"] == "Viajes"
    assert (await owner.send("PATCH", nickname=None)).status_code == 422


@pytest.mark.asyncio
@pytest.mark.parametrize("new_day", [16, 5, 31])
async def test_moving_the_cutoff_bills_each_installment_once(
    owner: Owner, new_day: int
) -> None:
    await owner.open_card()
    await owner.buy(600_000, date(2025, 12, 10), installments_total=6)
    owner.at(date(2025, 12, 17))
    assert (await owner.set(statement_cutoff_day=new_day))["statement_cutoff_day"] == new_day

    statements = (await owner.read(date(2026, 7, 10)))["statements"]

    assert sum(s["installments_due_minor"] for s in statements) == 600_000
    assert {s["installments_due_minor"] for s in statements} <= {100_000, 0}
    # The first cycle after the change is a whole one, not a single day.
    second = statements[-2]
    length = date.fromisoformat(second["cycle_ends_on"]) - date.fromisoformat(
        second["cycle_starts_on"]
    )
    assert length.days >= 20


@pytest.mark.asyncio
async def test_a_card_is_cancelled_only_without_debt(owner: Owner) -> None:
    await owner.open_card(management_fee_minor=30_000)
    await owner.buy(1_200_000, date(2025, 12, 10), installments_total=12)

    refused = await owner.send("PATCH", status="cancelled", nickname="Vieja")
    assert (refused.status_code, refused.json()["type"]) == (409, "credit_card_has_balance")
    card = await owner.read()
    assert (card["status"], card["nickname"]) == ("active", "Principal")

    await owner.pay(1_200_000, date(2025, 12, 10), settles_all=True)
    assert (await owner.set(status="cancelled"))["status"] == "cancelled"
    # A cancelled card stops charging its management fee.
    assert (await owner.statement(date(2026, 1, 16)))["closing_balance_minor"] == 0


@pytest.mark.asyncio
async def test_another_members_card_does_not_exist(
    owner: Owner, client: AsyncClient
) -> None:
    await owner.open_card()
    statement = await owner.statement(date(2025, 12, 16))
    stranger = await _register(client, "papa@example.com")
    requests = [
        ("PATCH", owner.url, {"nickname": "Mía"}),
        (
            "POST", f"{CARDS}/quote",
            {"card_id": owner.card_id, "amount_minor": 100, "purchased_on": "2025-12-16"},
        ),
        (
            "PUT", f"{owner.url}/statements/{statement['id']}/bank-figures",
            {
                "minimum_payment_minor": 1, "total_payment_minor": 1,
                "payment_due_on": "2025-12-30",
            },
        ),
    ]
    for method, url, body in requests:
        response = await client.request(method, url, json=body, headers=stranger)
        assert response.status_code == 404, url
        assert (await client.request(method, url, json=body)).status_code == 401, url


@pytest.mark.asyncio
async def test_the_next_statement_counts_interest_already_certain(owner: Owner) -> None:
    await owner.open_card()
    await owner.buy(1_000_000, date(2025, 12, 10))

    assert (await owner.read(date(2025, 12, 30)))["next_statement_minor"] == 0
    # The limit date passed with 1.000.000 unpaid: 20.000 will be charged.
    card = await owner.read(date(2025, 12, 31))
    assert card["outstanding_minor"] == 1_000_000
    assert card["next_statement_minor"] == 20_000
