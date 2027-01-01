"""What the debts and the cards ask for in one month of the plan.

Nobody types these lines: each comes from its own module, and is worked out on
every read. A month still to come assumes that the ones before it get paid.
"""

from collections.abc import Collection, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.dates import add_months, month_end
from family_api.db.models.credit_card import (
    CreditCard,
    CreditCardPayment,
    CreditCardPurchase,
    CreditCardStatement,
)
from family_api.db.models.debt import Debt, DebtPayment
from family_api.services import credit_cards, debts
from family_api.services.plan_links import month_of


@dataclass(frozen=True)
class DebtLine:
    source: Literal["debt", "card"]
    source_id: UUID
    name: str
    planned_minor: int
    # Part of it the plan already counted when it was bought by card.
    counted_minor: int
    due_on: date | None
    is_estimate: bool
    payments: list[DebtPayment] | list[CreditCardPayment]


def _months_between(start: date, end: date) -> int:
    return (end.year - start.year) * 12 + end.month - start.month


# --- Debts ----------------------------------------------------------------


def _installment(
    debt: Debt, month: date, this_month: date, paid_before: int, paid_total: int
) -> tuple[int, date | None]:
    total, amount = debt.installments_total, debt.installment_amount_minor
    first = debt.first_installment_on
    assert total is not None and amount is not None and first is not None
    number = _months_between(first, month)
    if number < 0 or (number >= total and month != this_month):
        return 0, None
    # After the last one, whatever was left unpaid is still due this month.
    number = min(number, total - 1)
    already = paid_before
    if month > this_month:
        already = max(paid_total, min(number * amount, debt.principal_minor))
    due = min((number + 1) * amount, debt.principal_minor)
    return min(amount, max(due - already, 0)), add_months(first, number)


def _monthly(
    debt: Debt, month: date, this_month: date, paid_before: int, paid_total: int,
    paid_this_month: int,
) -> tuple[int, date | None]:
    created = debt.created_at.date()
    due_on = None
    if debt.due_day is not None:
        due_on = month.replace(day=min(debt.due_day, month_end(month).day))
        if created > due_on:
            return 0, None
    elif month < month_of(created):
        return 0, None
    minimum = debt.minimum_payment_minor or 0
    left = debt.principal_minor - paid_before
    if month > this_month:
        ahead = _months_between(this_month, month) - 1
        left = (
            debt.principal_minor - paid_total
            - max(minimum - paid_this_month, 0) - minimum * ahead
        )
    return (min(minimum, max(left, 0)), due_on) if left > 0 else (0, None)


async def _debt_lines(
    session: AsyncSession, member_id: UUID, month: date, today: date
) -> list[DebtLine]:
    owed = [debt for debt, _ in await debts.list_debts_with_outstanding(session, member_id)]
    payments: dict[UUID, list[DebtPayment]] = {debt.id: [] for debt in owed}
    for payment in await session.scalars(
        select(DebtPayment)
        .where(DebtPayment.debt_id.in_(payments))
        .order_by(DebtPayment.paid_on, DebtPayment.id)
    ):
        payments[payment.debt_id].append(payment)

    this_month = month_of(today)
    lines = []
    for debt in owed:
        paid_total = sum(p.amount_minor for p in payments[debt.id])
        paid_before = sum(p.amount_minor for p in payments[debt.id] if p.paid_on < month)
        in_month = [p for p in payments[debt.id] if month_of(p.paid_on) == month]
        if debt.installments_total is not None:
            planned, due_on = _installment(debt, month, this_month, paid_before, paid_total)
            if month < month_of(debt.created_at.date()):
                planned = 0
        else:
            planned, due_on = _monthly(
                debt, month, this_month, paid_before, paid_total,
                sum(p.amount_minor for p in payments[debt.id] if month_of(p.paid_on) == this_month),
            )
        # One with a day but no amount still has to be remembered.
        without_amount = (
            debt.installments_total is None
            and debt.minimum_payment_minor is None
            and due_on is not None
        )
        if planned or in_month or without_amount:
            lines.append(
                DebtLine("debt", debt.id, debt.name, planned, 0, due_on, False, in_month)
            )
    return lines


# --- Cards ----------------------------------------------------------------


@dataclass(frozen=True)
class _Cycle:
    """A cut-off and what is paid after it, which is what pays it."""

    starts_on: date
    ends_on: date
    due_on: date
    total_minor: int
    paid_until: date
    is_estimate: bool = False


def _closed(statements: Sequence[CreditCardStatement]) -> list[_Cycle]:
    ends = [*(s.cycle_ends_on for s in statements[1:]), date.max][: len(statements)]
    return [
        _Cycle(
            s.cycle_starts_on, s.cycle_ends_on, s.confirmed_due_on or s.payment_due_on,
            s.closing_balance_minor if s.confirmed_total_minor is None
            else s.confirmed_total_minor,
            until,
        )
        for s, until in zip(statements, ends, strict=True)
    ]


async def _card_lines(
    session: AsyncSession, member_id: UUID, month: date, today: date, plan_start: date
) -> list[DebtLine]:
    lines = []
    for card in await credit_cards.list_cards(session, member_id):
        figures = await credit_cards.card_figures(session, card, today)
        statements = (
            await session.scalars(
                select(CreditCardStatement)
                .where(CreditCardStatement.card_id == card.id)
                .order_by(CreditCardStatement.cycle_starts_on)
            )
        ).all()
        payments = (
            await session.scalars(
                select(CreditCardPayment)
                .where(CreditCardPayment.card_id == card.id)
                .order_by(CreditCardPayment.paid_on, CreditCardPayment.id)
            )
        ).all()
        purchases = (
            await session.scalars(
                select(CreditCardPurchase).where(CreditCardPurchase.card_id == card.id)
            )
        ).all()
        cycles = _closed(statements)
        opens = cycles[-1].ends_on + timedelta(days=1) if cycles else date.min
        open_cycle = _Cycle(
            opens, figures.next_cutoff_on,
            figures.next_cutoff_on + timedelta(days=card.payment_due_days),
            figures.next_statement_minor, figures.next_cutoff_on, is_estimate=True,
        )
        cycles.append(open_cycle)
        found = [
            _card_line(card, cycle, purchases, payments, plan_start)
            for cycle in cycles
            if month_of(cycle.due_on) == month
        ]
        if not statements:
            found += _before_any_statement(card, month, purchases, payments, plan_start)
        if month > month_of(open_cycle.due_on):
            found.append(_later(card, month, open_cycle, purchases, figures))
        lines += [line for line in found if line.planned_minor or line.payments]
    return lines


def _counted(
    purchases: Sequence[CreditCardPurchase], start: date, end: date, plan_start: date
) -> int:
    """Paid in one go and already taken away the month they were bought. Those
    from before the plan were never counted, so they still have to be."""
    return sum(
        p.amount_minor
        for p in purchases
        if p.kind == "purchase"
        and p.installments_total is None
        and start <= p.counted_on <= end
        and (p.plan_month or p.purchased_on) >= plan_start
    )


def _card_line(
    card: CreditCard, cycle: _Cycle, purchases: Sequence[CreditCardPurchase],
    payments: Sequence[CreditCardPayment], plan_start: date,
) -> DebtLine:
    return DebtLine(
        "card", card.id, card.nickname, cycle.total_minor,
        _counted(purchases, cycle.starts_on, cycle.ends_on, plan_start),
        cycle.due_on, cycle.is_estimate,
        [p for p in payments if cycle.ends_on < p.counted_on <= cycle.paid_until],
    )


def _before_any_statement(
    card: CreditCard, month: date, purchases: Sequence[CreditCardPurchase],
    payments: Sequence[CreditCardPayment], plan_start: date,
) -> list[DebtLine]:
    """Paid before the first cut-off: no statement asked for it."""
    early = [p for p in payments if month_of(p.paid_on) == month]
    if not early:
        return []
    counted = _counted(purchases, date.min, early[-1].paid_on, plan_start)
    return [DebtLine("card", card.id, card.nickname, 0, counted, None, False, early)]


def _later(
    card: CreditCard, month: date, open_cycle: _Cycle,
    purchases: Sequence[CreditCardPurchase], figures: credit_cards.CardFigures,
) -> DebtLine:
    """The installments already agreed, without interest: nothing else is known."""
    after = _months_between(open_cycle.due_on, month)
    total = sum(
        p.installment_amount_minor or 0
        for p in purchases
        if p.installments_total is not None
        and figures.purchases[p.id].remaining_minor
        and figures.purchases[p.id].installments_billed + 1 + after <= p.installments_total
    )
    return DebtLine(
        "card", card.id, card.nickname, total, 0,
        add_months(open_cycle.due_on, after), True, [],
    )


async def debt_lines(
    session: AsyncSession, member_id: UUID, month: date, today: date, plan_start: date,
    disabled: Collection[str],
) -> list[DebtLine]:
    """Those of a module switched off are left out, like its notices."""
    lines: list[DebtLine] = []
    if "debts" not in disabled:
        lines += await _debt_lines(session, member_id, month, today)
    if "cards" not in disabled:
        lines += await _card_lines(session, member_id, month, today, plan_start)
    return sorted(lines, key=lambda x: (x.due_on or date.max, x.name.casefold()))
