"""Pure credit-card statement math. No DB, no models, no I/O.

Everything here matches FR-M2-26 through FR-M2-30 of
docs/superpowers/specs/2026-09-28-credit-cards-design.md. Rate arithmetic
uses Decimal internally so nothing rounds through binary floating point;
every value that crosses back out is a plain int of minor units.
"""

import calendar
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_CEILING, ROUND_HALF_UP, Decimal

from family_api.dates import add_months


@dataclass(frozen=True)
class StatementFigures:
    interest_charged_minor: int
    closing_balance_minor: int
    minimum_payment_minor: int


@dataclass(frozen=True)
class BalanceFigures:
    outstanding_minor: int
    remaining_minimum_minor: int
    current_cycle_balance_minor: int
    deferred_minor: int
    used_minor: int
    available_minor: int


def _round_pct(amount_minor: int, pct: Decimal) -> int:
    exact = Decimal(amount_minor) * pct / Decimal(100)
    return int(exact.to_integral_value(rounding=ROUND_HALF_UP))


def _ceil_pct(amount_minor: int, pct: Decimal) -> int:
    exact = Decimal(amount_minor) * pct / Decimal(100)
    return int(exact.to_integral_value(rounding=ROUND_CEILING))


def compute_statement(
    *,
    opening_balance_minor: int,
    purchases_total_minor: int,
    installments_due_minor: int,
    payments_total_minor: int,
    interest_rate_monthly_pct: Decimal,
    minimum_payment_pct: Decimal,
    minimum_payment_floor_minor: int | None,
    previous_interest_minor: int = 0,
    paid_on_time_minor: int = 0,
) -> StatementFigures:
    """FR-M2-28 (interest), FR-M2-29 (minimum payment).

    Interest falls on what was left of the previous statement at its limit
    date, and never on the interest that statement charged."""
    interest_base = max(
        min(
            opening_balance_minor - previous_interest_minor,
            opening_balance_minor - paid_on_time_minor,
        ),
        0,
    )
    interest_charged = _round_pct(interest_base, interest_rate_monthly_pct)
    closing_balance = max(
        opening_balance_minor
        + purchases_total_minor
        + installments_due_minor
        + interest_charged
        - payments_total_minor,
        0,
    )
    revolving_principal = max(closing_balance - installments_due_minor - interest_charged, 0)
    computed_minimum = (
        interest_charged
        + installments_due_minor
        + _ceil_pct(revolving_principal, minimum_payment_pct)
    )
    minimum_payment = min(
        closing_balance, max(minimum_payment_floor_minor or 0, computed_minimum)
    )
    return StatementFigures(
        interest_charged_minor=interest_charged,
        closing_balance_minor=closing_balance,
        minimum_payment_minor=minimum_payment,
    )


def compute_balance(
    *,
    credit_limit_minor: int,
    statement_balance_minor: int,
    minimum_payment_minor: int,
    paid_minor: int,
    open_charges_minor: int,
    deferred_minor: int,
) -> BalanceFigures:
    """What is left to pay and what the card has used of its limit.

    `paid_minor` is what was paid since the latest statement. It settles that
    statement first; only the excess lowers the open cycle's charges."""
    outstanding = max(statement_balance_minor - paid_minor, 0)
    paid_over_statement = max(paid_minor - statement_balance_minor, 0)
    current_cycle = max(open_charges_minor - paid_over_statement, 0)
    used = outstanding + current_cycle + deferred_minor
    return BalanceFigures(
        outstanding_minor=outstanding,
        remaining_minimum_minor=max(minimum_payment_minor - paid_minor, 0),
        current_cycle_balance_minor=current_cycle,
        deferred_minor=deferred_minor,
        used_minor=used,
        available_minor=max(credit_limit_minor - used, 0),
    )


def _installment_due_dates(
    installments_total: int, first_installment_on: date, counts_on: date
) -> list[date]:
    """Those scheduled before the purchase counts fall due on `counts_on`."""
    return [
        max(add_months(first_installment_on, i), counts_on) for i in range(installments_total)
    ]


def deferred_capital(
    *,
    amount_minor: int,
    installments_total: int,
    first_installment_on: date,
    counts_on: date,
    today: date,
) -> int:
    """The share of one purchase whose installments have not fallen due yet."""
    due_dates = _installment_due_dates(installments_total, first_installment_on, counts_on)
    remaining = sum(due_on > today for due_on in due_dates)
    return amount_minor * remaining // installments_total


def installment_due_in_cycle(
    *,
    installments_total: int,
    installment_amount_minor: int,
    first_installment_on: date,
    cycle_starts_on: date,
    cycle_ends_on: date,
    counts_on: date = date.min,
) -> int:
    """What one purchase's installment plan adds to one cycle.

    Each installment appears exactly once, in the cycle containing its
    scheduled date, regardless of whether earlier installments were paid
    (FR-M2-23). Those scheduled before the purchase counts fall due together
    on `counts_on`.
    """
    due_dates = _installment_due_dates(installments_total, first_installment_on, counts_on)
    return installment_amount_minor * sum(
        cycle_starts_on <= due_on <= cycle_ends_on for due_on in due_dates
    )


def _day_in_month(month_first: date, day: int) -> date:
    last_day = calendar.monthrange(month_first.year, month_first.month)[1]
    return month_first.replace(day=min(day, last_day))


def next_cutoff_on_or_after(cutoff_day: int, start: date) -> date:
    """The first cut-off date that is on or after `start`."""
    candidate = _day_in_month(start.replace(day=1), cutoff_day)
    if candidate < start:
        candidate = _day_in_month(add_months(start.replace(day=1), 1), cutoff_day)
    return candidate
