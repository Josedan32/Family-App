"""The bank's figures close a statement: nothing dated by its cut-off is added
to them. Cut-off on the 15th; every amount here is made up."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.credit_card import (
    CreditCard,
    CreditCardPayment,
    CreditCardPurchase,
    CreditCardStatement,
)
from family_api.db.models.household import HouseholdMember
from family_api.ids import new_id
from family_api.services import credit_cards as cards
from family_api.services.households import create_household

TODAY = date(2026, 1, 20)
BANK_BALANCE = 90_000


class Holder:
    def __init__(self, session: AsyncSession, member: HouseholdMember, card: CreditCard) -> None:
        self.session, self.member, self.card = session, member, card

    async def buy(self, amount: int, on: date, **extra: bool) -> CreditCardPurchase:
        return await cards.add_purchase(
            self.session, self.member, self.card.id, "Compra", None, amount, on,
            None, None, None, **extra,
        )

    async def pay(self, amount: int, on: date, **extra: bool) -> CreditCardPayment:
        return await cards.add_payment(
            self.session, self.member, self.card.id, amount, on, None, **extra
        )

    async def confirm(self, **extra: list) -> None:  # type: ignore[type-arg]
        last = await cards.latest_statement(self.session, self.card.id)
        assert last is not None
        await cards.confirm_bank_figures(
            self.session, self.member, self.card.id, last.id,
            BANK_BALANCE, BANK_BALANCE, date(2026, 1, 30), **extra,
        )

    async def debt(self) -> tuple[int, int]:
        """Left to pay of the statement, and what the open cycle adds."""
        balance = (await cards.card_figures(self.session, self.card, TODAY)).balance
        return balance.outstanding_minor, balance.current_cycle_balance_minor


@pytest.fixture
async def holder(
    db_session: AsyncSession, make_user, monkeypatch: pytest.MonkeyPatch
) -> Holder:
    monkeypatch.setattr(cards, "today_in", lambda _: TODAY)
    _, member = await create_household(db_session, await make_user(), "Hogar")
    card = await cards.create_card(
        db_session, member, "Visa", "Banco", 5_000_000, Decimal("2"), Decimal("5"), None, 15, 15
    )
    await db_session.execute(
        update(CreditCard)
        .where(CreditCard.id == card.id)
        .values(created_at=datetime(2026, 1, 1, 17, tzinfo=UTC))
    )
    await db_session.refresh(card)
    await cards.ensure_statements_current(db_session, card, TODAY)
    return Holder(db_session, member, card)


async def test_entries_dated_by_a_confirmed_cutoff_add_nothing(holder: Holder) -> None:
    await holder.confirm()

    bought = await holder.buy(40_000, date(2026, 1, 15))
    paid = await holder.pay(25_000, date(2026, 1, 12))

    assert (bought.counts_on, paid.counts_on) == (date(2026, 1, 15), date(2026, 1, 12))
    assert await holder.debt() == (BANK_BALANCE, 0)


async def test_what_the_bank_left_for_the_next_statement_counts(holder: Holder) -> None:
    await holder.confirm()

    bought = await holder.buy(40_000, date(2026, 1, 15), billed_next=True)
    await holder.pay(10_000, date(2026, 1, 15), billed_next=True)
    await holder.buy(7_000, date(2026, 1, 18))

    assert bought.counts_on == date(2026, 1, 16)
    assert await holder.debt() == (BANK_BALANCE - 10_000, 47_000)


async def test_confirming_takes_back_what_was_counted_late(holder: Holder) -> None:
    await holder.buy(40_000, date(2026, 1, 10))
    await holder.pay(25_000, date(2026, 1, 12))
    next_one = await holder.buy(6_000, date(2026, 1, 15))
    assert await holder.debt() == (0, 21_000)

    await holder.confirm(billed_next=[next_one.id])
    assert await holder.debt() == (BANK_BALANCE, 6_000)

    # Correcting the figures later moves nothing again.
    await holder.confirm()
    assert await holder.debt() == (BANK_BALANCE, 6_000)


async def test_without_the_banks_figures_late_entries_still_count(holder: Holder) -> None:
    bought = await holder.buy(40_000, date(2026, 1, 10))

    assert bought.counts_on == date(2026, 1, 16)
    assert await holder.debt() == (0, 40_000)


async def test_an_entry_recorded_after_the_confirmed_statement_can_be_deleted(
    holder: Holder,
) -> None:
    await holder.confirm()
    # One transaction has one now(): put the statement before the entry.
    await holder.session.execute(
        update(CreditCardStatement).values(
            generated_at=CreditCardStatement.generated_at - timedelta(minutes=1)
        )
    )
    bought = await holder.buy(40_000, date(2026, 1, 10))

    await cards.delete_purchase(holder.session, holder.member, holder.card.id, bought.id)

    assert await holder.debt() == (BANK_BALANCE, 0)


async def test_settling_everything_pays_the_open_cycle_whatever_its_date(
    holder: Holder,
) -> None:
    await holder.confirm()
    await holder.buy(30_000, date(2026, 1, 18))

    await holder.pay(BANK_BALANCE + 30_000, date(2026, 1, 15), settles_all=True)

    assert await holder.debt() == (0, 0)


async def test_a_statement_loaded_ahead_is_followed_by_a_whole_cycle(holder: Holder) -> None:
    """Loaded by hand before its last day, one day short of the cut-off."""
    session, card = holder.session, holder.card
    session.add(
        CreditCardStatement(
            id=new_id(), household_id=card.household_id, card_id=card.id,
            cycle_starts_on=date(2026, 1, 16), cycle_ends_on=date(2026, 2, 14),
            generated_at=datetime(2026, 1, 20, tzinfo=UTC),
            opening_balance_minor=0, purchases_total_minor=0, installments_due_minor=0,
            interest_charged_minor=0, payments_total_minor=0, closing_balance_minor=0,
            minimum_payment_minor=0, payment_due_on=date(2026, 3, 1),
        )
    )
    await session.flush()

    assert await cards.ensure_statements_current(session, card, date(2026, 2, 20)) == []
    figures = await cards.card_figures(session, card, date(2026, 2, 20))
    assert figures.next_cutoff_on == date(2026, 3, 15)
