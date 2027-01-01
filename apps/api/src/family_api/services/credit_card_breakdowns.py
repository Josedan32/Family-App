"""What a statement went into. No DB, no I/O.

A statement keeps its totals and never the entries behind them, so the entries
are added up again and shown only when they match what was billed.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime
from uuid import UUID

from family_api.db.models.credit_card import CreditCardStatement
from family_api.services.credit_card_plans import Cycle, Plan, cycle_charge
from family_api.services.shares import basis_points

UNCATEGORIZED_LABEL = "Sin categoría"


@dataclass(frozen=True)
class Entry:
    plan: Plan
    category_id: UUID | None
    recorded_at: datetime


@dataclass(frozen=True)
class CategoryShare:
    category_id: UUID | None
    name: str
    amount_minor: int
    share_bp: int


@dataclass(frozen=True)
class StatementBreakdown:
    spent_minor: int
    interest_minor: int
    fees_minor: int
    categories: list[CategoryShare]

    @property
    def bank_minor(self) -> int:
        return self.interest_minor + self.fees_minor


@dataclass(frozen=True)
class _Billed:
    spent: dict[UUID | None, int]
    interest_minor: int
    fees_minor: int

    @property
    def spent_minor(self) -> int:
        return sum(self.spent.values())

    @property
    def is_empty(self) -> bool:
        return not (self.spent or self.interest_minor or self.fees_minor)


def _add_up(entries: Iterable[Entry], cycle: Cycle, earlier_ends: list[date]) -> _Billed:
    spent: dict[UUID | None, int] = {}
    interest = fees = 0
    for entry in entries:
        charge = cycle_charge(entry.plan, cycle, earlier_ends, cycle.ends_on)
        interest += charge.interest_minor
        if entry.plan.kind == "charge":
            fees += charge.capital_minor
        elif charge.capital_minor:
            spent[entry.category_id] = spent.get(entry.category_id, 0) + charge.capital_minor
    return _Billed(spent, interest, fees)


def break_down(
    statement: CreditCardStatement, entries: list[Entry], statement_ends: list[date],
    names: dict[UUID, str],
) -> StatementBreakdown | None:
    """Null when the entries do not explain the statement: one loaded by hand
    with only its total has nothing to show."""
    cycle = Cycle(statement.cycle_starts_on, statement.cycle_ends_on)
    earlier = [end for end in statement_ends if end < cycle.starts_on]
    on_time = [e for e in entries if e.recorded_at <= statement.generated_at]
    # Recorded afterwards, and already in the figures the bank confirmed.
    late = _add_up(
        (e for e in entries if e.recorded_at > statement.generated_at), cycle, earlier
    )
    if statement.confirmed_at is None and not late.is_empty:
        return None

    billed_minor = statement.purchases_total_minor + statement.installments_due_minor
    billed = _add_up(on_time, cycle, earlier)
    if billed.spent_minor != billed_minor:
        # A statement loaded by hand does not bill again the plans that were
        # paid off during its cycle.
        billed = _add_up(
            (e for e in on_time if (e.plan.settled_on or date.max) > cycle.ends_on),
            cycle, earlier,
        )
    if billed.spent_minor != billed_minor:
        return None

    spent = dict(billed.spent)
    for category_id, amount in late.spent.items():
        spent[category_id] = spent.get(category_id, 0) + amount
    interest = statement.interest_charged_minor + late.interest_minor
    fees = statement.fees_total_minor + late.fees_minor
    if not (spent or interest or fees):
        return None
    return StatementBreakdown(sum(spent.values()), interest, fees, _shares_of(spent, names))


def _shares_of(spent: dict[UUID | None, int], names: dict[UUID, str]) -> list[CategoryShare]:
    """Largest first; what has no category goes last."""
    rows = sorted(
        (
            (category_id, names[category_id] if category_id else UNCATEGORIZED_LABEL, amount)
            for category_id, amount in spent.items()
        ),
        key=lambda row: (row[0] is None, -row[2], row[1].casefold()),
    )
    shares = basis_points([amount for _, _, amount in rows])
    return [
        CategoryShare(category_id, name, amount, share)
        for (category_id, name, amount), share in zip(rows, shares, strict=True)
    ]
