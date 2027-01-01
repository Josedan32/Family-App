"""What each statement went into, by category. Every amount here is made up."""

from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.credit_card import CreditCard, CreditCardPurchase, CreditCardStatement
from family_api.db.models.household import HouseholdMember
from family_api.db.models.seeded import Category
from family_api.ids import new_id
from family_api.services import credit_cards as cards
from family_api.services.credit_card_breakdowns import StatementBreakdown
from family_api.services.households import create_household

CUTOFF = date(2026, 1, 15)
AFTER = date(2026, 1, 20)


class Holder:
    def __init__(
        self, session: AsyncSession, member: HouseholdMember, card: CreditCard,
        categories: list[Category],
    ) -> None:
        self.session, self.member, self.card = session, member, card
        self.food, self.home = categories

    async def buy(
        self, amount: int, category: Category | None, *, recorded: date,
        on: date = date(2026, 1, 10), kind: str = "purchase", installments: int | None = None,
    ) -> CreditCardPurchase:
        purchase = await cards.add_purchase(
            self.session, self.member, self.card.id, "Compra",
            category.id if category else None, amount, on, installments, None, None, kind=kind,
        )
        # One transaction has one now(), so the order is set by hand.
        await self.session.execute(
            update(CreditCardPurchase)
            .where(CreditCardPurchase.id == purchase.id)
            .values(created_at=datetime(recorded.year, recorded.month, recorded.day, tzinfo=UTC))
        )
        return purchase

    async def close(self) -> CreditCardStatement:
        await cards.ensure_statements_current(self.session, self.card, AFTER)
        await self.session.execute(
            update(CreditCardStatement).values(generated_at=datetime(2026, 1, 16, tzinfo=UTC))
        )
        last = await cards.latest_statement(self.session, self.card.id)
        assert last is not None
        await self.session.refresh(last)
        return last

    async def breakdown(self) -> StatementBreakdown | None:
        last = await cards.latest_statement(self.session, self.card.id)
        assert last is not None
        found = await cards.statement_breakdowns(self.session, self.card, [last])
        return found.get(last.id)


@pytest.fixture
async def holder(db_session: AsyncSession, make_user, monkeypatch: pytest.MonkeyPatch) -> Holder:
    monkeypatch.setattr(cards, "today_in", lambda _: AFTER)
    _, member = await create_household(db_session, await make_user(), "Hogar")
    card = await cards.create_card(
        db_session, member, "Visa", "Banco", 5_000_000, Decimal("2"), Decimal("5"), None, 15, 15,
        management_fee_minor=9_000,
    )
    await db_session.execute(
        update(CreditCard)
        .where(CreditCard.id == card.id)
        .values(created_at=datetime(2026, 1, 1, 17, tzinfo=UTC))
    )
    await db_session.refresh(card)
    categories = list(
        await db_session.scalars(
            select(Category)
            .where(Category.household_id == member.household_id, Category.kind == "expense")
            .order_by(Category.name)
            .limit(2)
        )
    )
    return Holder(db_session, member, card, categories)


def parts(found: StatementBreakdown) -> list[tuple[UUID | None, int, int]]:
    return [(c.category_id, c.amount_minor, c.share_bp) for c in found.categories]


async def test_groups_what_was_billed_with_the_largest_first(holder: Holder) -> None:
    early = date(2026, 1, 11)
    await holder.buy(20_000, holder.food, recorded=early)
    await holder.buy(90_000, holder.home, recorded=early, installments=3)
    await holder.buy(30_000, holder.food, recorded=early)
    await holder.buy(20_000, None, recorded=early)
    await holder.buy(1_000, None, recorded=early, kind="charge")
    await holder.close()

    found = await holder.breakdown()

    assert found is not None
    assert parts(found) == [
        (holder.food.id, 50_000, 5_000), (holder.home.id, 30_000, 3_000), (None, 20_000, 2_000),
    ]
    assert found.categories[0].name == holder.food.name
    assert (found.spent_minor, found.interest_minor, found.fees_minor) == (100_000, 0, 10_000)
    assert found.bank_minor == 10_000


async def test_includes_what_was_recorded_after_confirming(holder: Holder) -> None:
    last = await holder.close()
    await cards.confirm_bank_figures(
        holder.session, holder.member, holder.card.id, last.id, 60_000, 60_000, date(2026, 1, 30)
    )
    await holder.buy(40_000, holder.food, recorded=AFTER)
    await holder.buy(2_000, None, recorded=AFTER, kind="charge")

    found = await holder.breakdown()

    assert found is not None
    assert parts(found) == [(holder.food.id, 40_000, 10_000)]
    assert found.fees_minor == 11_000


async def test_says_nothing_when_the_entries_do_not_add_up(holder: Holder) -> None:
    """A statement loaded by hand, without its purchases."""
    session, card = holder.session, holder.card
    await holder.buy(40_000, holder.food, recorded=date(2026, 1, 11))
    session.add(
        CreditCardStatement(
            id=new_id(), household_id=card.household_id, card_id=card.id,
            cycle_starts_on=date(2026, 1, 1), cycle_ends_on=CUTOFF,
            generated_at=datetime(2026, 1, 16, tzinfo=UTC),
            opening_balance_minor=0, purchases_total_minor=0, installments_due_minor=0,
            interest_charged_minor=0, payments_total_minor=0, closing_balance_minor=70_000,
            minimum_payment_minor=0, payment_due_on=date(2026, 1, 30),
        )
    )
    await session.flush()

    assert await holder.breakdown() is None


async def test_says_nothing_when_unconfirmed_entries_came_later(holder: Holder) -> None:
    await holder.close()
    bought = await holder.buy(40_000, holder.food, recorded=AFTER)
    await holder.session.execute(
        update(CreditCardPurchase)
        .where(CreditCardPurchase.id == bought.id)
        .values(counts_on=bought.purchased_on)
    )

    assert await holder.breakdown() is None


async def test_leaves_out_a_plan_already_paid_off_in_a_loaded_statement(holder: Holder) -> None:
    plan = await holder.buy(
        600_000, holder.home, recorded=date(2026, 1, 3), on=date(2026, 1, 2), installments=24
    )
    last = await holder.close()
    payment = await cards.add_payment(
        holder.session, holder.member, holder.card.id, 600_000, date(2026, 1, 5), None
    )
    await holder.session.execute(
        update(CreditCardPurchase)
        .where(CreditCardPurchase.id == plan.id)
        .values(settled_by_payment_id=payment.id)
    )
    payment.counts_on = date(2026, 1, 5)
    last.installments_due_minor = 0
    await cards.confirm_bank_figures(
        holder.session, holder.member, holder.card.id, last.id, 40_000, 40_000, date(2026, 1, 30)
    )
    await holder.buy(40_000, holder.food, recorded=AFTER)

    found = await holder.breakdown()

    assert found is not None
    assert parts(found) == [(holder.food.id, 40_000, 10_000)]


async def test_the_detail_carries_it_and_the_list_does_not(
    client: AsyncClient, holder: Holder
) -> None:
    await holder.buy(50_000, holder.food, recorded=date(2026, 1, 11))
    await holder.close()
    login = await client.post(
        "/api/v1/auth/login",
        json={"email": "daniel@example.com", "password": "correct-horse-battery"},
    )
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    detail = (await client.get(f"/api/v1/me/credit-cards/{holder.card.id}", headers=headers)).json()
    listed = (await client.get("/api/v1/me/credit-cards", headers=headers)).json()

    assert detail["statements"][-1]["breakdown"] == {
        "spent_minor": 50_000, "bank_minor": 9_000, "interest_minor": 0, "fees_minor": 9_000,
        "categories": [{
            "category_id": str(holder.food.id), "name": holder.food.name,
            "amount_minor": 50_000, "share_bp": 10_000,
        }],
    }
    assert "breakdown" not in listed[0]["latest_statement"]
