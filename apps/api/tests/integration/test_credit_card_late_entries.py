"""Every purchase and payment counts: in its own cycle, or in the open one
when that cycle had already closed (or never existed) when it was recorded."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api import periods
from family_api.db.models.credit_card import CreditCard, CreditCardPayment, CreditCardPurchase
from family_api.db.models.household import HouseholdMember
from family_api.ids import new_id
from family_api.services import credit_cards as cards
from family_api.services.households import create_household

CREATED = datetime(2026, 1, 1, 17, tzinfo=UTC)
CYCLE_FIELDS = (
    "cycle_starts_on", "cycle_ends_on", "opening_balance_minor", "purchases_total_minor",
    "installments_due_minor", "interest_charged_minor", "payments_total_minor",
    "closing_balance_minor", "minimum_payment_minor", "payment_due_on", "generated_at",
)


async def _card(
    db_session: AsyncSession, make_user, created_at: datetime = CREATED
) -> tuple[HouseholdMember, CreditCard]:
    _, member = await create_household(db_session, await make_user(), "Hogar")
    card = await cards.create_card(
        db_session, member, "Visa", "Bancolombia", 5_000_000,
        Decimal("0"), Decimal("5"), None, 15, 15,
    )
    await db_session.execute(
        update(CreditCard).where(CreditCard.id == card.id).values(created_at=created_at)
    )
    await db_session.refresh(card)
    return member, card


async def _buy(
    session: AsyncSession, member: HouseholdMember, card: CreditCard, amount: int, on: date,
    plan: tuple[int, int, date] | tuple[None, None, None] = (None, None, None),
) -> CreditCardPurchase:
    return await cards.add_purchase(
        session, member, card.id, "Mercado", None, amount, on, *plan
    )


@pytest.mark.asyncio
async def test_a_purchase_older_than_the_card_counts_in_its_first_cycle(
    db_session: AsyncSession, make_user
) -> None:
    member, card = await _card(db_session, make_user)

    purchase = await _buy(db_session, member, card, 100_000, date(2025, 12, 31))

    assert purchase.purchased_on == date(2025, 12, 31)
    assert purchase.counts_on == date(2026, 1, 1)
    assert await cards.current_cycle_balance(db_session, card, date(2026, 1, 1)) == 100_000
    [statement] = await cards.ensure_statements_current(db_session, card, date(2026, 1, 20))
    assert statement.purchases_total_minor == 100_000


@pytest.mark.asyncio
async def test_a_late_purchase_counts_in_the_open_cycle_and_can_be_deleted(
    db_session: AsyncSession, make_user
) -> None:
    member, card = await _card(db_session, make_user)
    [closed] = await cards.ensure_statements_current(db_session, card, date(2026, 1, 20))
    before = {name: getattr(closed, name) for name in CYCLE_FIELDS}

    purchase = await _buy(db_session, member, card, 80_000, date(2026, 1, 10))

    assert purchase.counts_on == date(2026, 1, 16)
    assert await cards.current_cycle_balance(db_session, card, date(2026, 1, 20)) == 80_000
    assert await cards.ensure_statements_current(db_session, card, date(2026, 1, 20)) == []
    await db_session.refresh(closed)
    assert {name: getattr(closed, name) for name in CYCLE_FIELDS} == before

    await cards.delete_purchase(db_session, member, card.id, purchase.id)
    assert await cards.current_cycle_balance(db_session, card, date(2026, 1, 20)) == 0


@pytest.mark.asyncio
async def test_a_late_purchase_is_locked_once_its_cycle_closes(
    db_session: AsyncSession, make_user
) -> None:
    member, card = await _card(db_session, make_user)
    await cards.ensure_statements_current(db_session, card, date(2026, 1, 20))
    purchase = await _buy(db_session, member, card, 80_000, date(2026, 1, 10))

    [closed] = await cards.ensure_statements_current(db_session, card, date(2026, 2, 20))

    assert closed.purchases_total_minor == 80_000
    with pytest.raises(cards.PurchaseAlreadyBilledError):
        await cards.delete_purchase(db_session, member, card.id, purchase.id)


@pytest.mark.asyncio
async def test_a_late_payment_reduces_what_is_left_of_the_statement(
    db_session: AsyncSession, make_user
) -> None:
    member, card = await _card(db_session, make_user)
    await _buy(db_session, member, card, 100_000, date(2026, 1, 5))
    await cards.ensure_statements_current(db_session, card, date(2026, 1, 20))

    payment = await cards.add_payment(
        db_session, member, card.id, 30_000, date(2026, 1, 12), None
    )

    assert payment.paid_on == date(2026, 1, 12)
    assert payment.counts_on == date(2026, 1, 16)
    assert await cards.outstanding_minor(db_session, card, date(2026, 1, 20)) == 70_000
    assert await cards.current_cycle_balance(db_session, card, date(2026, 1, 20)) == 0
    await cards.delete_payment(db_session, member, card.id, payment.id)
    assert await cards.outstanding_minor(db_session, card, date(2026, 1, 20)) == 100_000
    assert await cards.current_cycle_balance(db_session, card, date(2026, 1, 20)) == 0


@pytest.mark.asyncio
async def test_a_late_plan_counts_every_installment_exactly_once(
    db_session: AsyncSession, make_user
) -> None:
    """Three installments, two of them already past when the card was created."""
    member, card = await _card(db_session, make_user)
    await _buy(
        db_session, member, card, 300_000, date(2025, 11, 3),
        (3, 100_000, date(2025, 11, 20)),
    )

    # Due 20 Nov and 20 Dec count now; 20 Jan counts in its own cycle.
    assert await cards.current_cycle_balance(db_session, card, date(2026, 1, 10)) == 200_000
    statements = await cards.ensure_statements_current(db_session, card, date(2026, 5, 20))
    assert [s.installments_due_minor for s in statements] == [200_000, 100_000, 0, 0, 0]


@pytest.mark.asyncio
async def test_a_purchase_dated_today_keeps_its_date(
    db_session: AsyncSession, make_user
) -> None:
    member, card = await _card(db_session, make_user)
    await cards.ensure_statements_current(db_session, card, date(2026, 1, 20))

    purchase = await _buy(db_session, member, card, 50_000, date(2026, 1, 20))
    payment = await cards.add_payment(
        db_session, member, card.id, 10_000, date(2026, 1, 20), None
    )

    assert purchase.counts_on == payment.counts_on == date(2026, 1, 20)
    assert await cards.current_cycle_balance(db_session, card, date(2026, 1, 20)) == 40_000


@pytest.mark.asyncio
async def test_rows_without_counts_on_use_their_own_date(
    db_session: AsyncSession, make_user
) -> None:
    """The previous version of the API keeps inserting without the column."""
    member, card = await _card(db_session, make_user)
    purchase = CreditCardPurchase(
        id=new_id(), household_id=member.household_id, card_id=card.id,
        description="Mercado", amount_minor=100_000, purchased_on=date(2026, 1, 10),
    )
    payment = CreditCardPayment(
        id=new_id(), household_id=member.household_id, card_id=card.id,
        amount_minor=40_000, paid_on=date(2026, 1, 11),
    )
    db_session.add_all([purchase, payment])
    await db_session.flush()

    assert await cards.current_cycle_balance(db_session, card, date(2026, 1, 12)) == 60_000
    [statement] = await cards.ensure_statements_current(db_session, card, date(2026, 1, 20))
    assert statement.closing_balance_minor == 60_000
    with pytest.raises(cards.PurchaseAlreadyBilledError):
        await cards.delete_purchase(db_session, member, card.id, purchase.id)
    with pytest.raises(cards.PaymentAlreadyBilledError):
        await cards.delete_payment(db_session, member, card.id, payment.id)


async def _household_card(client: AsyncClient) -> tuple[dict[str, str], str]:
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
    created = await client.post(
        "/api/v1/me/credit-cards",
        json={
            "nickname": "Visa", "bank_label": "Bancolombia", "credit_limit_minor": 5_000_000,
            "interest_rate_monthly_pct": 0, "minimum_payment_pct": 5,
            "statement_cutoff_day": 10, "payment_due_days": 15,
        },
        headers=headers,
    )
    return headers, created.json()["id"]


def _at(monkeypatch: pytest.MonkeyPatch, moment: datetime) -> None:
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):  # type: ignore[no-untyped-def]
            return moment.astimezone(tz)

    monkeypatch.setattr(periods, "datetime", Clock)


@pytest.mark.asyncio
async def test_the_evening_belongs_to_the_households_day(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """8 p.m. in Bogotá on 10 March, the cut-off day, is already the 11th in UTC."""
    headers, card_id = await _household_card(client)
    evening = datetime(2026, 3, 11, 1, tzinfo=UTC)
    await db_session.execute(
        update(CreditCard).where(CreditCard.id == card_id).values(created_at=evening)
    )
    db_session.expire_all()
    _at(monkeypatch, evening + timedelta(minutes=5))

    bought = await client.post(
        f"/api/v1/me/credit-cards/{card_id}/purchases",
        json={"description": "Cena", "amount_minor": 100_000, "purchased_on": "2026-03-10"},
        headers=headers,
    )
    card = (await client.get(f"/api/v1/me/credit-cards/{card_id}", headers=headers)).json()

    assert bought.json()["counts_on"] == "2026-03-10"
    assert card["latest_statement"] is None
    assert card["current_cycle_balance_minor"] == 100_000
    listed = (await client.get("/api/v1/me/credit-cards", headers=headers)).json()
    assert listed[0]["current_cycle_balance_minor"] == 100_000

    # The next evening the cycle has closed, everywhere the balance shows.
    _at(monkeypatch, evening + timedelta(days=1))
    members = (await client.get("/api/v1/households/current", headers=headers)).json()["members"]
    seen = await client.get(f"/api/v1/members/{members[0]['id']}/credit-cards", headers=headers)
    assert seen.json()[0]["outstanding_minor"] == 100_000


@pytest.mark.asyncio
async def test_the_detail_reports_when_each_entry_counts(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    headers, card_id = await _household_card(client)
    today = periods.today_in("America/Bogota")
    base = f"/api/v1/me/credit-cards/{card_id}"
    await client.post(
        f"{base}/purchases",
        json={"description": "Vieja", "amount_minor": 90_000, "purchased_on": "2020-01-10"},
        headers=headers,
    )
    paid = await client.post(
        f"{base}/payments", json={"amount_minor": 20_000, "paid_on": "2020-01-11"},
        headers=headers,
    )

    assert paid.json()["current_cycle_balance_minor"] == 70_000
    detail = (await client.get(base, headers=headers)).json()
    assert detail["purchases"][0]["purchased_on"] == "2020-01-10"
    assert detail["purchases"][0]["counts_on"] == today.isoformat()
    assert detail["payments"][0]["paid_on"] == "2020-01-11"
    assert detail["payments"][0]["counts_on"] == today.isoformat()

    # The month's spending still follows the real date.
    summary = await client.get("/api/v1/me/monthly-summary?period=2020-01", headers=headers)
    assert summary.json()["debt_payments_minor"] == 20_000
