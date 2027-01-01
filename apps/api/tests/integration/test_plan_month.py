"""One month of the plan: what was planned, what happened and what is left.

Every figure is invented. "Today" is 8 January 2027, as in the approved design.
"""

from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

import pytest
import pytest_asyncio
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.credit_card import CreditCard, CreditCardPurchase
from family_api.db.models.debt import Debt
from family_api.db.models.household import HouseholdMember
from family_api.db.models.plan import PlanLine, PlanSection
from family_api.db.models.seeded import Category
from family_api.db.models.transaction import Transaction
from family_api.services import credit_cards, debts, plan, plan_links, plan_month, savings
from family_api.services import transactions as transaction_service
from family_api.services.households import create_household
from family_api.services.plan import LineInput
from family_api.services.plan_month import LineFigures, MonthPlan

DEC, JAN, FEB, MAR = (
    date(2026, 12, 1), date(2027, 1, 1), date(2027, 2, 1), date(2027, 3, 1)
)
TODAY = date(2027, 1, 8)


class Plan:
    """A member, their plan and short names to fill it."""

    def __init__(self, session: AsyncSession, member: HouseholdMember) -> None:
        self.session, self.member = session, member
        self.categories: dict[tuple[str, str], UUID] = {}
        self.sections: dict[str, PlanSection] = {}

    async def setup(self) -> None:
        for category in await self.session.scalars(
            select(Category).where(Category.household_id == self.member.household_id)
        ):
            self.categories[category.kind, category.name] = category.id
        for section in await plan.ensure_sections(self.session, self.member):
            self.sections[section.kind] = section

    def expense(self, name: str) -> UUID:
        return self.categories["expense", name]

    async def line(
        self, kind: str, name: str, amount: int, *, starts: date = JAN, **fields: Any
    ) -> PlanLine:
        if kind == "income":
            fields.setdefault("category_id", self.categories["income", "Salario"])
        elif kind != "save" and not fields.get("is_reserved"):
            fields.setdefault("category_id", self.expense("Casa"))
        return await plan.add_line(
            self.session, self.member, self.sections[kind].id,
            LineInput(name=name, amount_minor=amount, starts_month=starts, **fields),
        )

    async def move(
        self, amount: int, on: date, category: str = "Casa", *, kind: str = "expense",
        line: PlanLine | None = None, month: date | None = None, sub: UUID | None = None,
    ) -> Transaction:
        return await transaction_service.create_transaction(
            self.session, self.member, kind, [self.categories[kind, category]], amount, on,
            place=plan_links.Place(line.id if line else None, month, sub),
        )

    async def month(self, month: date = JAN, today: date = TODAY) -> MonthPlan:
        return await plan_month.month_plan(self.session, self.member, month, today)

    async def figures(self, name: str, month: date = JAN, today: date = TODAY) -> LineFigures:
        return _find(await self.month(month, today), name)


def _names(result: MonthPlan) -> list[str]:
    return [line.name for section in result.sections for line in section.lines]


def _find(result: MonthPlan, name: str) -> LineFigures:
    [line] = [x for section in result.sections for x in section.lines if x.name == name]
    return line


@pytest_asyncio.fixture
async def p(db_session: AsyncSession, make_user) -> Plan:
    _, member = await create_household(db_session, await make_user(), "Hogar")
    built = Plan(db_session, member)
    await built.setup()
    return built


@pytest.mark.asyncio
async def test_what_is_left_follows_the_plan_until_something_happens(p: Plan) -> None:
    await p.line("income", "Sueldo", 2_000_000, due_day=5)
    rent = await p.line("bill", "Arriendo", 800_000, due_day=10)
    food = await p.line("spend", "Mercado", 400_000, category_id=p.expense("Comida"))
    await p.line("spend", "Sin anotar", 100_000, is_reserved=True)
    await p.line("save", "Ahorro", 200_000)

    assert (await p.month()).left_minor == 500_000

    # A bill paid for less leaves the difference; a spend within its plan, nothing.
    await p.move(750_000, TODAY, line=rent)
    await p.move(150_000, TODAY, "Comida", line=food)
    result = await p.month()
    assert result.left_minor == 550_000
    assert _find(result, "Arriendo").done
    assert _find(result, "Mercado").remaining_minor == 250_000

    # Going over takes the excess from what is left.
    await p.move(300_000, TODAY, "Comida", line=food)
    result = await p.month()
    assert result.left_minor == 500_000
    assert _find(result, "Mercado").over_minor == 50_000


@pytest.mark.asyncio
async def test_progress_counts_what_has_to_be_done(p: Plan) -> None:
    await p.line("income", "Sueldo", 1_000_000, due_day=5)
    rent = await p.line("bill", "Arriendo", 300_000, due_day=3)
    await p.line("bill", "Internet", 80_000, due_day=10)
    await p.line("spend", "Mercado", 100_000)
    await p.line("save", "Ahorro", 50_000)
    await p.move(300_000, TODAY, line=rent)

    result = await p.month()
    assert (result.done_count, result.total_count) == (1, 4)
    assert result.pending_minor == 130_000
    assert result.next is not None
    assert (result.next.name, result.next.due_on) == ("Internet", date(2027, 1, 10))


@pytest.mark.asyncio
async def test_a_bill_is_late_only_while_unpaid(p: Plan) -> None:
    rent = await p.line("bill", "Arriendo", 300_000, due_day=3)
    assert (await p.figures("Arriendo")).late
    await p.move(300_000, TODAY, line=rent)
    line = await p.figures("Arriendo")
    assert (line.late, line.done_on) == (False, TODAY)


@pytest.mark.asyncio
async def test_day_31_falls_on_the_last_day_of_a_short_month(p: Plan) -> None:
    await p.line("bill", "Arriendo", 300_000, due_day=31)
    assert (await p.figures("Arriendo", FEB)).due_on == date(2027, 2, 28)


@pytest.mark.asyncio
async def test_lines_show_only_in_their_months(p: Plan) -> None:
    await p.line("bill", "Siempre", 10_000)
    await p.line("bill", "Hasta febrero", 10_000, ends_month=FEB)
    await p.line("bill", "Solo enero", 10_000, ends_month=JAN)
    await p.line("income", "Prima", 10_000, months=[6, 12])

    assert _names(await p.month(FEB)) == ["Siempre", "Hasta febrero"]
    assert _names(await p.month(MAR)) == ["Siempre"]
    assert _names(await p.month(date(2027, 6, 1))) == ["Prima", "Siempre"]


# --- Which month and line a movement belongs to ---------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize("explicit", [True, False], ids=["chosen", "by-category"])
async def test_a_salary_at_the_end_of_a_month_is_for_the_next(p: Plan, explicit: bool) -> None:
    line = await p.line("income", "Sueldo", 900_000, due_day=30, counts_next_month=True)
    await p.move(
        900_000, date(2027, 1, 29), "Salario", kind="income", line=line if explicit else None
    )

    january, february = await p.month(JAN), await p.month(FEB)
    assert _find(january, "Sueldo").real_minor == 0
    assert january.unplanned == []
    assert _find(february, "Sueldo").real_minor == 900_000
    assert _find(february, "Sueldo").due_on == date(2027, 1, 30)


@pytest.mark.asyncio
async def test_a_late_salary_still_counts_for_the_month_that_started(p: Plan) -> None:
    await p.line("income", "Sueldo", 900_000, due_day=30, counts_next_month=True)
    await p.move(900_000, date(2027, 2, 1), "Salario", kind="income")
    assert (await p.figures("Sueldo", FEB)).done


@pytest.mark.asyncio
async def test_an_expense_finds_its_line_by_subcategory_then_category(p: Plan) -> None:
    casa = p.expense("Casa")
    luz = await plan.add_subcategory(p.session, p.member, casa, "Luz")
    await p.line("bill", "Recibo de la luz", 60_000, subcategory_id=luz.id)
    await p.line("bill", "Arriendo", 300_000)
    await p.line("spend", "Cosas de la casa", 100_000)
    await p.move(55_000, TODAY, sub=luz.id)
    await p.move(20_000, TODAY)

    result = await p.month()
    assert _find(result, "Recibo de la luz").real_minor == 55_000
    assert _find(result, "Cosas de la casa").real_minor == 20_000
    # A bill is never taken as paid just because its category matches.
    assert not _find(result, "Arriendo").done


@pytest.mark.asyncio
async def test_what_fits_no_line_or_two_is_left_to_place(p: Plan) -> None:
    await p.line("income", "Sueldo", 500_000)
    await p.line("spend", "Una", 50_000)
    await p.line("spend", "Otra", 50_000)
    await p.move(30_000, TODAY)
    await p.move(20_000, TODAY, "Ropa")
    await p.move(10_000, TODAY, "Regalos", kind="income")

    result = await p.month()
    assert sorted(m.amount_minor for m in result.unplanned) == [10_000, 20_000, 30_000]
    assert result.unplanned_expenses_minor == 50_000
    assert result.unplanned_income_minor == 10_000
    assert result.left_minor == 500_000 - 100_000 - 50_000 + 10_000


# --- Changing a line ------------------------------------------------------


@pytest.mark.asyncio
async def test_a_change_from_a_month_on_leaves_the_past_as_it_was(p: Plan) -> None:
    line = await p.line("bill", "Arriendo", 300_000, due_day=5)
    await p.move(300_000, date(2027, 1, 5), line=line)
    await p.move(320_000, date(2027, 2, 5), line=line)
    fields = LineInput(
        name="Arriendo", amount_minor=320_000, starts_month=JAN, due_day=5,
        category_id=p.expense("Casa"),
    )
    await plan.change_line(p.session, p.member, line.id, FEB, "onward", fields)

    january, february = await p.figures("Arriendo", JAN), await p.figures("Arriendo", FEB)
    assert (january.planned_minor, january.real_minor) == (300_000, 300_000)
    assert (february.planned_minor, february.real_minor) == (320_000, 320_000)
    assert (await p.figures("Arriendo", MAR)).planned_minor == 320_000


@pytest.mark.asyncio
async def test_a_change_for_one_month_leaves_the_others(p: Plan) -> None:
    line = await p.line("bill", "Arriendo", 300_000, due_day=5)
    for month in (JAN, FEB, MAR):
        await p.move(300_000, month.replace(day=5), line=line)
    fields = LineInput(
        name="Arriendo", amount_minor=350_000, starts_month=JAN, due_day=6,
        category_id=p.expense("Casa"),
    )
    await plan.change_line(p.session, p.member, line.id, FEB, "only", fields)

    plans = [(await p.figures("Arriendo", m)).planned_minor for m in (JAN, FEB, MAR)]
    assert plans == [300_000, 350_000, 300_000]
    for month in (JAN, FEB, MAR):
        assert (await p.figures("Arriendo", month)).real_minor == 300_000


@pytest.mark.asyncio
async def test_removing_a_line_keeps_the_months_before(p: Plan) -> None:
    line = await p.line("bill", "Gimnasio", 90_000)
    await p.move(90_000, date(2027, 1, 5), line=line)
    await p.move(90_000, date(2027, 2, 5), line=line)
    await plan.remove_line(p.session, p.member, line.id, FEB)

    assert (await p.figures("Gimnasio", JAN)).done
    february = await p.month(FEB)
    assert _names(february) == []
    assert february.unplanned_expenses_minor == 90_000

    await plan.remove_line(p.session, p.member, line.id, JAN)
    assert _names(await p.month(JAN)) == []


# --- Cards ----------------------------------------------------------------


async def _card(p: Plan, cutoff: int = 15, days: int = 10) -> CreditCard:
    card = await credit_cards.create_card(
        p.session, p.member, "Visa", "Banco", 5_000_000, Decimal("2"), Decimal("5"),
        None, cutoff, days,
    )
    await p.session.execute(
        update(CreditCard).where(CreditCard.id == card.id)
        .values(created_at=datetime(2026, 12, 1, 17, tzinfo=UTC))
    )
    await p.session.refresh(card)
    return card


async def _buy(
    p: Plan, card: CreditCard, amount: int, on: date, line: PlanLine | None = None,
    installments: int | None = None, kind: str = "purchase",
) -> CreditCardPurchase:
    purchase = await credit_cards.add_purchase(
        p.session, p.member, card.id, "Compra", p.expense("Comida"), amount, on,
        installments, None, None, kind=kind,
    )
    if line is not None:
        await plan_links.place_purchase(
            p.session, p.member, purchase, plan_links.Place(line.id, None, None)
        )
    return purchase


@pytest.mark.asyncio
async def test_a_card_purchase_is_taken_away_once(p: Plan) -> None:
    await p.line("income", "Sueldo", 1_000_000)
    food = await p.line("spend", "Mercado", 300_000, category_id=p.expense("Comida"))
    card = await _card(p)
    await _buy(p, card, 200_000, date(2027, 1, 20), food)

    january = await p.month(JAN, date(2027, 2, 16))
    assert _find(january, "Mercado").real_minor == 200_000
    assert _find(january, "Mercado").movements[0].payment_method == "card"

    # The statement of 15 February bills it, and February does not lose it again.
    february = await p.month(FEB, date(2027, 2, 16))
    visa = _find(february, "Visa")
    assert (visa.planned_minor, visa.counted_minor) == (200_000, 200_000)
    assert visa.due_on == date(2027, 2, 25)
    assert february.left_minor == 700_000

    await credit_cards.add_payment(
        p.session, p.member, card.id, 200_000, date(2027, 2, 20), None
    )
    february = await p.month(FEB, date(2027, 2, 21))
    assert _find(february, "Visa").done
    assert february.left_minor == 700_000


@pytest.mark.asyncio
async def test_what_was_bought_before_the_plan_is_still_to_be_paid(p: Plan) -> None:
    await p.line("income", "Sueldo", 1_000_000)
    card = await _card(p)
    await _buy(p, card, 400_000, date(2026, 12, 20))
    await _buy(p, card, 50_000, date(2027, 1, 10))

    january = await p.month(JAN, date(2027, 1, 16))
    visa = _find(january, "Visa")
    assert (visa.planned_minor, visa.counted_minor) == (450_000, 50_000)
    assert january.unplanned_expenses_minor == 50_000
    assert january.left_minor == 1_000_000 - 50_000 - 400_000


@pytest.mark.asyncio
async def test_an_installment_purchase_counts_by_its_installments(p: Plan) -> None:
    await p.line("income", "Sueldo", 1_000_000)
    await p.line("spend", "Mercado", 300_000, category_id=p.expense("Comida"))
    card = await _card(p)
    await _buy(p, card, 300_000, date(2027, 1, 10), installments=3)

    january = await p.month(JAN, date(2027, 1, 16))
    assert _find(january, "Mercado").real_minor == 0
    assert january.unplanned == []
    assert _find(january, "Visa").counted_minor == 0
    assert _find(january, "Visa").planned_minor >= 100_000

    march = _find(await p.month(MAR, date(2027, 1, 16)), "Visa")
    assert (march.planned_minor, march.is_estimate) == (100_000, True)
    assert march.due_on == date(2027, 3, 25)
    assert "Visa" not in _names(await p.month(date(2027, 4, 1), date(2027, 1, 16)))


@pytest.mark.asyncio
async def test_the_statement_still_open_is_an_estimate(p: Plan) -> None:
    await p.line("income", "Sueldo", 1_000_000)
    card = await _card(p)
    await _buy(p, card, 400_000, date(2026, 12, 20))
    visa = await p.figures("Visa", JAN, TODAY)
    assert (visa.planned_minor, visa.is_estimate) == (400_000, True)
    assert visa.due_on == date(2027, 1, 25)


# --- Debts ----------------------------------------------------------------


async def _debt(p: Plan, **fields: Any) -> Debt:
    await p.line("spend", "Sin anotar", 1, is_reserved=True)
    debt = await debts.create_debt(
        p.session, p.member, "Moto", "bank", "Banco", fields.pop("principal", 900_000),
        None, **{"due_day": None, **fields},
    )
    await p.session.execute(
        update(Debt).where(Debt.id == debt.id)
        .values(created_at=datetime(2026, 12, 1, 17, tzinfo=UTC))
    )
    await p.session.refresh(debt)
    return debt


@pytest.mark.asyncio
async def test_a_debt_brings_its_installment_and_its_payment(p: Plan) -> None:
    debt = await _debt(
        p, installments_total=3, installment_amount_minor=300_000,
        first_installment_on=date(2027, 1, 20),
    )
    line = await p.figures("Moto")
    assert (line.planned_minor, line.due_on, line.done) == (300_000, date(2027, 1, 20), False)
    assert line.section_kind == "debt"

    await debts.add_payment(p.session, p.member, debt.id, 300_000, TODAY, None)
    assert (await p.figures("Moto")).done
    assert (await p.figures("Moto", FEB)).planned_minor == 300_000
    assert _names(await p.month(date(2027, 4, 1))) == ["Sin anotar"]


@pytest.mark.asyncio
async def test_a_debt_paid_ahead_asks_for_nothing(p: Plan) -> None:
    debt = await _debt(
        p, installments_total=3, installment_amount_minor=300_000,
        first_installment_on=date(2027, 1, 20),
    )
    await debts.add_payment(p.session, p.member, debt.id, 300_000, date(2026, 12, 28), None)
    assert _names(await p.month(JAN)) == ["Sin anotar"]


@pytest.mark.asyncio
async def test_a_monthly_minimum_stops_with_the_debt(p: Plan) -> None:
    await _debt(p, principal=250_000, due_day=12, minimum_payment_minor=100_000)
    amounts = [
        line.planned_minor
        for month in (JAN, FEB, MAR, date(2027, 4, 1))
        for section in (await p.month(month)).sections
        for line in section.lines if line.name == "Moto"
    ]
    assert amounts == [100_000, 100_000, 50_000]


# --- Savings --------------------------------------------------------------


@pytest.mark.asyncio
async def test_savings_come_from_their_goal(p: Plan) -> None:
    trip = await savings.create_goal(p.session, p.member, "Viaje", 1_000_000, None)
    await p.line("income", "Sueldo", 500_000)
    await p.line("save", "Viaje al mar", 100_000, goal_id=trip.id)
    await savings.add_entry(p.session, p.member, trip.id, "deposit", 40_000, DEC, None)
    await savings.add_entry(p.session, p.member, trip.id, "deposit", 60_000, TODAY, None)

    result = await p.month()
    line = _find(result, "Viaje al mar")
    assert (line.real_minor, line.remaining_minor, line.done) == (60_000, 40_000, False)
    assert line.goal is not None
    assert (line.goal.balance_minor, line.goal.target_minor) == (100_000, 1_000_000)
    assert result.left_minor == 400_000


@pytest.mark.asyncio
async def test_savings_outside_the_plan_are_money_gone_too(p: Plan) -> None:
    trip = await savings.create_goal(p.session, p.member, "Viaje", 1_000_000, None)
    await p.line("income", "Sueldo", 500_000)
    await savings.add_entry(p.session, p.member, trip.id, "deposit", 60_000, TODAY, None)
    result = await p.month()
    assert _find(result, "Viaje").real_minor == 60_000
    assert result.left_minor == 440_000
    assert result.total_count == 1

    # A line without a goal takes whatever no other line claims.
    await p.line("save", "Ahorro", 100_000)
    result = await p.month()
    assert "Viaje" not in _names(result)
    assert _find(result, "Ahorro").real_minor == 60_000


@pytest.mark.asyncio
async def test_another_members_money_never_shows(p: Plan, make_user) -> None:
    other = await make_user(email="otra@example.com")
    _, stranger = await create_household(p.session, other, "Otro hogar")
    theirs = Plan(p.session, stranger)
    await theirs.setup()
    await theirs.line("bill", "Ajeno", 10_000)
    await theirs.move(10_000, TODAY)
    await p.line("bill", "Propio", 20_000)

    result = await p.month()
    assert _names(result) == ["Propio"]
    assert result.unplanned == []
