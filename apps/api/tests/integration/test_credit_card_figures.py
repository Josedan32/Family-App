"""What a card charges and what is left to pay (FR-M2-28, FR-M2-30).

One card throughout: 2 % a month, cut-off on the 15th, limit date on the 30th,
and a 1.000.000 purchase billed on 15 December.
"""

from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api import periods
from family_api.db.models.credit_card import CreditCard, CreditCardStatement
from family_api.db.models.household import HouseholdMember
from family_api.services import credit_cards as cards
from family_api.services.households import create_household

CARD_FACE = {"network", "last_four", "expires"}
CREATED = datetime(2025, 12, 1, 17, tzinfo=UTC)
CLOSED = date(2025, 12, 16)
JANUARY_CLOSED = date(2026, 1, 16)
CARD = {
    "nickname": "Principal", "bank_label": "Banco", "credit_limit_minor": 5_000_000,
    "interest_rate_monthly_pct": 2, "minimum_payment_pct": 5,
    "statement_cutoff_day": 15, "payment_due_days": 15, "minimum_method": "percentage",
}


async def _billed_card(db_session: AsyncSession, make_user) -> tuple[HouseholdMember, CreditCard]:
    _, member = await create_household(db_session, await make_user(), "Hogar")
    card = await cards.create_card(
        db_session, member, "Principal", "Banco", 5_000_000,
        Decimal("2"), Decimal("5"), None, 15, 15,
    )
    await db_session.execute(
        update(CreditCard).where(CreditCard.id == card.id).values(created_at=CREATED)
    )
    await db_session.refresh(card)
    await cards.add_purchase(
        db_session, member, card.id, "Nevera", None, 1_000_000, date(2025, 12, 10),
        None, None, None,
    )
    [december] = await cards.ensure_statements_current(db_session, card, CLOSED)
    assert december.closing_balance_minor == 1_000_000
    assert december.payment_due_on == date(2025, 12, 30)
    return member, card


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("payments", "interest"),
    [
        ([(1_000_000, date(2025, 12, 30))], 0),
        ([(1_300_000, date(2025, 12, 20))], 0),
        ([(400_000, date(2025, 12, 30))], 12_000),
        ([(1_000_000, date(2026, 1, 5))], 20_000),
        ([(400_000, date(2025, 12, 20)), (600_000, date(2026, 1, 5))], 12_000),
        ([], 20_000),
    ],
    ids=["paid", "overpaid", "partly", "paid-late", "partly-then-late", "unpaid"],
)
async def test_interest_is_charged_only_on_what_was_not_paid_on_time(
    db_session: AsyncSession, make_user, payments: list[tuple[int, date]], interest: int
) -> None:
    member, card = await _billed_card(db_session, make_user)
    for amount, paid_on in payments:
        await cards.add_payment(db_session, member, card.id, amount, paid_on, None)

    [january] = await cards.ensure_statements_current(db_session, card, JANUARY_CLOSED)

    assert january.opening_balance_minor == 1_000_000
    assert january.interest_charged_minor == interest


@pytest.mark.asyncio
async def test_interest_is_not_charged_on_the_previous_interest(
    db_session: AsyncSession, make_user
) -> None:
    _, card = await _billed_card(db_session, make_user)

    january, february, march = await cards.ensure_statements_current(
        db_session, card, date(2026, 3, 16)
    )

    assert january.closing_balance_minor == 1_020_000
    assert february.opening_balance_minor == 1_020_000
    assert february.interest_charged_minor == 20_000
    # Only the latest interest is known apart from the capital: 1.040.000 - 20.000.
    assert march.interest_charged_minor == 20_400


@pytest.mark.asyncio
async def test_a_payment_recorded_after_the_cutoff_is_on_time_by_its_own_date(
    db_session: AsyncSession, make_user
) -> None:
    """The January statement closes over an unpaid balance and stays as it is.
    The payment made on 28 January is recorded once February has closed too."""
    member, card = await _billed_card(db_session, make_user)
    await cards.ensure_statements_current(db_session, card, date(2026, 2, 16))
    before = {
        s.id: (s.interest_charged_minor, s.closing_balance_minor)
        for s in await db_session.scalars(
            select(CreditCardStatement).where(CreditCardStatement.card_id == card.id)
        )
    }
    february_balance = (await cards.latest_statement(db_session, card.id)).closing_balance_minor

    payment = await cards.add_payment(
        db_session, member, card.id, february_balance, date(2026, 1, 28), None
    )
    [march] = await cards.ensure_statements_current(db_session, card, date(2026, 3, 16))

    assert payment.counts_on == date(2026, 2, 16)
    assert march.payments_total_minor == february_balance
    assert march.interest_charged_minor == 0
    for statement_id, figures in before.items():
        kept = await db_session.get(CreditCardStatement, statement_id)
        assert (kept.interest_charged_minor, kept.closing_balance_minor) == figures


def _at(monkeypatch: pytest.MonkeyPatch, day: date) -> None:
    noon = datetime(day.year, day.month, day.day, 17, tzinfo=UTC)

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):  # type: ignore[no-untyped-def]
            return noon.astimezone(tz)

    monkeypatch.setattr(periods, "datetime", Clock)


class Api:
    """The owner's card, read through every endpoint that reports it."""

    def __init__(self, client: AsyncClient, headers: dict[str, str], card_id: str) -> None:
        self.client, self.headers = client, headers
        self.url = f"/api/v1/me/credit-cards/{card_id}"

    async def buy(self, amount: int, on: date, **plan: Any) -> None:
        response = await self.client.post(
            f"{self.url}/purchases",
            json={
                "description": "Compra", "amount_minor": amount,
                "purchased_on": on.isoformat(), **plan,
            },
            headers=self.headers,
        )
        assert response.status_code == 201

    async def pay(self, amount: int, on: date) -> dict[str, Any]:
        response = await self.client.post(
            f"{self.url}/payments",
            json={"amount_minor": amount, "paid_on": on.isoformat()},
            headers=self.headers,
        )
        assert response.status_code == 201
        return dict(response.json())

    async def read(self) -> dict[str, Any]:
        """The same figures wherever the card is shown at full detail."""
        [listed] = (await self.client.get("/api/v1/me/credit-cards", headers=self.headers)).json()
        detail = (await self.client.get(self.url, headers=self.headers)).json()
        household = await self.client.get("/api/v1/households/current", headers=self.headers)
        member_id = household.json()["members"][0]["id"]
        [seen] = (
            await self.client.get(
                f"/api/v1/members/{member_id}/credit-cards", headers=self.headers
            )
        ).json()
        assert listed == {name: detail[name] for name in listed}
        # The face of the card is told to its owner only; the figures to both.
        assert seen == {name: listed[name] for name in listed if name not in CARD_FACE}
        return dict(listed)


@pytest.fixture
async def api(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> Api:
    """The card on 16 December: 1.000.000 billed, nothing paid."""
    registered = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "daniel@example.com",
            "password": "correct-horse-battery",
            "display_name": "Daniel",
        },
    )
    headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}
    await client.post("/api/v1/households", json={"name": "Hogar"}, headers=headers)
    _at(monkeypatch, date(2025, 12, 10))
    created = await client.post("/api/v1/me/credit-cards", json=CARD, headers=headers)
    card_id = created.json()["id"]
    await db_session.execute(
        update(CreditCard).where(CreditCard.id == card_id).values(created_at=CREATED)
    )
    db_session.expire_all()
    api = Api(client, headers, card_id)
    await api.buy(1_000_000, date(2025, 12, 10))
    _at(monkeypatch, CLOSED)
    return api


@pytest.mark.asyncio
async def test_an_unpaid_statement_is_counted_once_against_the_limit(api: Api) -> None:
    card = await api.read()

    assert card["outstanding_minor"] == 1_000_000
    assert card["remaining_minimum_minor"] == 50_000
    assert card["current_cycle_balance_minor"] == 0
    assert card["deferred_minor"] == 0
    assert card["available_minor"] == 4_000_000
    assert card["credit_used_ratio"] == pytest.approx(0.2)


@pytest.mark.asyncio
async def test_a_full_payment_clears_the_balance_the_same_day(api: Api) -> None:
    paid = await api.pay(1_000_000, CLOSED)

    assert paid["outstanding_minor"] == 0
    card = await api.read()
    assert card["outstanding_minor"] == 0
    assert card["remaining_minimum_minor"] == 0
    assert card["available_minor"] == 5_000_000
    # INV-D-14: the statement itself keeps what was billed.
    assert card["latest_statement"]["closing_balance_minor"] == 1_000_000
    assert card["latest_statement"]["minimum_payment_minor"] == 50_000


@pytest.mark.asyncio
async def test_a_partial_payment_lowers_the_balance_and_the_minimum(api: Api) -> None:
    await api.pay(30_000, CLOSED)
    card = await api.read()
    assert card["outstanding_minor"] == 970_000
    assert card["remaining_minimum_minor"] == 20_000

    await api.pay(20_000, CLOSED)
    card = await api.read()
    assert card["outstanding_minor"] == 950_000
    assert card["remaining_minimum_minor"] == 0


@pytest.mark.asyncio
async def test_a_payment_dated_ahead_waits_for_its_day(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    await api.pay(1_000_000, date(2025, 12, 20))
    assert (await api.read())["outstanding_minor"] == 1_000_000

    _at(monkeypatch, date(2025, 12, 20))
    assert (await api.read())["outstanding_minor"] == 0


@pytest.mark.asyncio
async def test_paying_over_the_statement_reduces_the_new_purchases(api: Api) -> None:
    await api.buy(500_000, CLOSED)
    assert (await api.read())["current_cycle_balance_minor"] == 500_000

    await api.pay(1_300_000, CLOSED)

    card = await api.read()
    assert card["outstanding_minor"] == 0
    assert card["current_cycle_balance_minor"] == 200_000
    assert card["available_minor"] == 4_800_000


@pytest.mark.asyncio
async def test_an_installment_purchase_takes_its_whole_capital_from_the_first_day(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    before = (await api.read())["available_minor"]
    await api.buy(
        1_200_000, CLOSED, installments_total=12, installment_amount_minor=100_000,
        first_installment_on="2026-01-10",
    )

    card = await api.read()
    assert card["deferred_minor"] == 1_200_000
    assert card["current_cycle_balance_minor"] == 0
    assert card["available_minor"] == before - 1_200_000
    assert card["credit_used_ratio"] == pytest.approx(0.44)

    # The first installment falls due: it moves to the open cycle, once.
    _at(monkeypatch, date(2026, 1, 10))
    card = await api.read()
    assert card["deferred_minor"] == 1_100_000
    assert card["current_cycle_balance_minor"] == 100_000
    assert card["available_minor"] == before - 1_200_000

    # Billed: it is in the statement, still once. 1.000.000 + 100.000 + 20.000.
    _at(monkeypatch, JANUARY_CLOSED)
    card = await api.read()
    assert card["outstanding_minor"] == 1_120_000
    assert card["current_cycle_balance_minor"] == 0
    assert card["deferred_minor"] == 1_100_000
    assert card["available_minor"] == 5_000_000 - 1_120_000 - 1_100_000


@pytest.mark.asyncio
async def test_a_late_plan_defers_only_what_the_open_cycle_does_not_count(api: Api) -> None:
    """B4: the installments already past fall due together in the open cycle."""
    await api.read()  # closes December, so the plan counts from the 16th
    await api.buy(
        1_000_000, date(2025, 10, 1), installments_total=3, installment_amount_minor=350_000,
        first_installment_on="2025-11-05",
    )

    card = await api.read()
    assert card["current_cycle_balance_minor"] == 700_000
    assert card["deferred_minor"] == 333_333


@pytest.mark.asyncio
async def test_available_credit_never_goes_below_zero(api: Api) -> None:
    await api.buy(4_500_000, CLOSED)

    card = await api.read()
    assert card["available_minor"] == 0
    assert card["credit_used_ratio"] == pytest.approx(1.1)


@pytest.mark.asyncio
async def test_the_members_total_follows_the_payment(
    api: Api, db_session: AsyncSession
) -> None:
    """The one number a summary shows is what the owner sees left to pay."""
    await api.pay(400_000, CLOSED)
    member_id = await db_session.scalar(select(CreditCard.member_id))

    assert await cards.total_outstanding(db_session, member_id) == 600_000
