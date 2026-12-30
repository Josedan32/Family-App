"""What one purchase bills, statement by statement. No DB, no models, no I/O.

A purchase with a rate bills one installment in each statement from the cycle
it counts in, so moving the cut-off day never skips or repeats one. A plan
without a rate was recorded by its three fields: it keeps falling due by date,
for its fixed amount and with no interest on top.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from family_api.services.credit_card_statements import (
    deferred_capital,
    installment_due_in_cycle,
    round_pct,
)


@dataclass(frozen=True)
class Plan:
    kind: str
    amount_minor: int
    # None: billed whole in one statement.
    installments_total: int | None
    purchased_on: date
    counts_on: date
    monthly_rate_pct: Decimal | None
    interest_from_purchase: bool = False
    # Only for a plan without a rate.
    installment_amount_minor: int | None = None
    first_installment_on: date | None = None
    # The day a payment settled the whole card.
    settled_on: date | None = None


@dataclass(frozen=True)
class Installment:
    capital_minor: int
    interest_minor: int


@dataclass(frozen=True)
class Cycle:
    starts_on: date
    ends_on: date


NOTHING = Installment(0, 0)


def installment(plan: Plan, number: int, cutoff_on: date) -> Installment:
    """The `number`-th installment, from 1. The last one takes the remainder."""
    total = plan.installments_total or 1
    each = plan.amount_minor // total
    pending = plan.amount_minor - each * (number - 1)
    capital = pending if number == total else each
    if plan.monthly_rate_pct is None or plan.kind == "charge":
        return Installment(capital, 0)
    if number > 1:
        return Installment(capital, round_pct(pending, plan.monthly_rate_pct))
    if plan.kind == "opening":
        days = 30 if total > 1 else 0
    elif plan.kind == "advance" or plan.interest_from_purchase:
        days = max((cutoff_on - plan.purchased_on).days, 0)
    else:
        days = 0
    return Installment(capital, round_pct(pending, plan.monthly_rate_pct, days))


def _is_by_date(plan: Plan) -> bool:
    return plan.monthly_rate_pct is None and plan.installments_total is not None


def _deferred_by_date(plan: Plan, today: date) -> int:
    assert plan.installments_total is not None
    assert plan.first_installment_on is not None
    return deferred_capital(
        amount_minor=plan.amount_minor, installments_total=plan.installments_total,
        first_installment_on=plan.first_installment_on, counts_on=plan.counts_on, today=today,
    )


def installments_billed(plan: Plan, statement_ends: list[date]) -> int:
    """How many installments the statements already generated include. The
    capital a payment settled at once is not an installment."""
    if plan.installments_total is None:
        return int(any(plan.counts_on <= e for e in statement_ends))
    before = plan.settled_on or date.max
    ends = [e for e in statement_ends if plan.counts_on <= e <= before]
    if _is_by_date(plan):
        if not ends:
            return 0
        left = deferred_capital(
            amount_minor=plan.installments_total, installments_total=plan.installments_total,
            first_installment_on=plan.first_installment_on or plan.counts_on,
            counts_on=plan.counts_on, today=max(ends),
        )
        return plan.installments_total - left
    return min(len(ends), plan.installments_total)


def unbilled_capital(plan: Plan, statement_ends: list[date]) -> int:
    """The capital no statement includes yet."""
    last_end = max(statement_ends, default=date.min)
    if plan.settled_on is not None and plan.settled_on <= last_end:
        return 0
    if _is_by_date(plan):
        return _deferred_by_date(plan, last_end)
    billed = installments_billed(plan, statement_ends)
    total = plan.installments_total or 1
    return 0 if billed == total else plan.amount_minor - plan.amount_minor // total * billed


def cycle_charge(
    plan: Plan, cycle: Cycle, statement_ends: list[date], through: date
) -> Installment:
    """What the plan adds to the open cycle up to `through`.

    Installments and interest fall on the cut-off day. A payment that settled
    the card brings the remaining capital to its own date, with no interest."""
    settled_on = plan.settled_on
    if settled_on is not None and settled_on < cycle.starts_on:
        return NOTHING
    settled = settled_on is not None and settled_on <= through

    if _is_by_date(plan):
        assert plan.installments_total is not None
        assert plan.installment_amount_minor is not None
        assert plan.first_installment_on is not None
        until = min(through, settled_on) if settled_on else through
        capital = installment_due_in_cycle(
            installments_total=plan.installments_total,
            installment_amount_minor=plan.installment_amount_minor,
            first_installment_on=plan.first_installment_on,
            cycle_starts_on=cycle.starts_on, cycle_ends_on=until, counts_on=plan.counts_on,
        )
        return Installment(capital + (_deferred_by_date(plan, until) if settled else 0), 0)

    remaining = unbilled_capital(plan, statement_ends)
    if remaining == 0:
        return NOTHING
    settled_early = settled and settled_on != cycle.ends_on
    falls_due = through >= cycle.ends_on >= plan.counts_on and not settled_early
    if plan.installments_total is None:
        if not cycle.starts_on <= plan.counts_on <= through:
            return NOTHING
        interest = installment(plan, 1, cycle.ends_on).interest_minor if falls_due else 0
        return Installment(remaining, interest)

    number = installments_billed(plan, statement_ends) + 1
    due = installment(plan, number, cycle.ends_on) if falls_due else NOTHING
    return Installment(remaining, due.interest_minor) if settled else due


def deferred(plan: Plan, cycle: Cycle, statement_ends: list[date], today: date) -> int:
    """Capital in installments that neither a statement nor the open cycle
    includes yet."""
    if plan.installments_total is None:
        return 0
    if plan.settled_on is not None and plan.settled_on <= today:
        return 0
    if _is_by_date(plan):
        return _deferred_by_date(plan, today)
    charged = cycle_charge(plan, cycle, statement_ends, today).capital_minor
    return unbilled_capital(plan, statement_ends) - charged
