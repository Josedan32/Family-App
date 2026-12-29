"""Everything the personal hub's finance page shows, for one month.

Composes figures other services already own; the queries here are the ones no
other screen needs. All arithmetic is in integers.
"""

from dataclasses import dataclass
from datetime import date, timedelta
from uuid import UUID

from sqlalchemy import extract, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import HouseholdMember
from family_api.db.models.seeded import Category
from family_api.db.models.transaction import Transaction
from family_api.db.models.transaction_category import TransactionCategory
from family_api.periods import month_bounds
from family_api.services import budgets as budget_service
from family_api.services import finance_summary as finance_summary_service
from family_api.services import savings as savings_service
from family_api.services.budgets import BudgetFigures
from family_api.services.finance_summary import MonthlySummaryFigures

MONTHS_SHOWN = 6
USAGE_WINDOW = timedelta(days=90)
OTHERS_LABEL = "Otras"


@dataclass(frozen=True)
class Slice:
    category_id: UUID | None
    name: str
    amount_minor: int
    share_bp: int


@dataclass(frozen=True)
class MonthFigures:
    period: str
    income_minor: int
    expenses_minor: int
    savings_balance_minor: int


@dataclass(frozen=True)
class FinanceOverview:
    summary: MonthlySummaryFigures
    categories: list[Slice]
    months: list[MonthFigures]
    budgets: list[BudgetFigures]
    uncategorized_card_minor: int
    category_usage: list[UUID]


def _shares(amounts: list[int]) -> list[int]:
    """Basis points that always add up to 10_000, by largest remainder."""
    total = sum(amounts)
    points = [amount * 10_000 // total for amount in amounts]
    by_remainder = sorted(
        range(len(amounts)), key=lambda i: amounts[i] * 10_000 % total, reverse=True
    )
    for i in by_remainder[: 10_000 - sum(points)]:
        points[i] += 1
    return points


def slices(rows: list[tuple[UUID, str, int]], keep: int = 6) -> list[Slice]:
    """Largest first, with the tail grouped once it holds two or more."""
    if not rows:
        return []
    ordered: list[tuple[UUID | None, str, int]] = [
        *sorted(rows, key=lambda row: (-row[2], row[1].casefold()))
    ]
    # Grouping a single category would only hide its name.
    if len(ordered) > keep + 1:
        rest = sum(amount for _, _, amount in ordered[keep:])
        ordered = [*ordered[:keep], (None, OTHERS_LABEL, rest)]
    shares = _shares([amount for _, _, amount in ordered])
    return [
        Slice(category_id, name, amount, share)
        for (category_id, name, amount), share in zip(ordered, shares, strict=True)
    ]


async def _expenses_by_category(
    session: AsyncSession, member_id: UUID, start: date, end: date
) -> list[tuple[UUID, str, int]]:
    """By primary category, so the amounts add up to the month's expenses."""
    rows = await session.execute(
        select(Category.id, Category.name, func.sum(Transaction.amount_minor))
        .join(Category, Category.id == Transaction.category_id)
        .where(
            Transaction.member_id == member_id,
            Transaction.kind == "expense",
            Transaction.occurred_on >= start,
            Transaction.occurred_on <= end,
        )
        .group_by(Category.id, Category.name)
    )
    return [(category_id, name, int(total)) for category_id, name, total in rows]


def _periods_ending_in(start: date) -> list[str]:
    last = start.year * 12 + start.month - 1
    return [
        f"{month // 12:04d}-{month % 12 + 1:02d}"
        for month in range(last - MONTHS_SHOWN + 1, last + 1)
    ]


async def _months(
    session: AsyncSession, member_id: UUID, start: date, end: date
) -> list[MonthFigures]:
    periods = _periods_ending_in(start)
    year = extract("year", Transaction.occurred_on)
    month = extract("month", Transaction.occurred_on)
    rows = await session.execute(
        select(year, month, Transaction.kind, func.sum(Transaction.amount_minor))
        .where(
            Transaction.member_id == member_id,
            Transaction.occurred_on >= month_bounds(periods[0])[0],
            Transaction.occurred_on <= end,
        )
        .group_by(year, month, Transaction.kind)
    )
    totals = {(f"{int(y):04d}-{int(m):02d}", kind): int(total) for y, m, kind, total in rows}
    return [
        MonthFigures(
            period=period,
            income_minor=totals.get((period, "income"), 0),
            expenses_minor=totals.get((period, "expense"), 0),
            savings_balance_minor=await savings_service.balance_as_of(
                session, member_id, month_bounds(period)[1]
            ),
        )
        for period in periods
    ]


async def _category_usage(session: AsyncSession, member_id: UUID, today: date) -> list[UUID]:
    """Categories of movements the member typed, most used first."""
    rows = await session.scalars(
        select(TransactionCategory.category_id)
        .join(Transaction, Transaction.id == TransactionCategory.transaction_id)
        .where(
            Transaction.member_id == member_id,
            Transaction.source == "manual",
            Transaction.occurred_on >= today - USAGE_WINDOW,
        )
        .group_by(TransactionCategory.category_id)
        .order_by(
            func.count().desc(),
            func.max(Transaction.occurred_on).desc(),
            TransactionCategory.category_id,
        )
    )
    return list(rows)


async def finance_overview(
    session: AsyncSession, member: HouseholdMember, start: date, end: date, today: date
) -> FinanceOverview:
    budgets, uncategorized = await budget_service.budget_figures(session, member, start, end)
    return FinanceOverview(
        summary=await finance_summary_service.monthly_summary(session, member.id, start, end),
        categories=slices(await _expenses_by_category(session, member.id, start, end)),
        months=await _months(session, member.id, start, end),
        budgets=budgets,
        uncategorized_card_minor=uncategorized,
        category_usage=await _category_usage(session, member.id, today),
    )
