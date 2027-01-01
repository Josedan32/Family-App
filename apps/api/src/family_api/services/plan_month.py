"""One month of a member's plan: what was planned, what happened, what is left.

Derived on every read and all in integers. What is left is the income minus
everything else. Each line counts once: a bill with what was paid, or its plan
until then; day-to-day spending and savings with whichever is higher; a card
without what the plan already counted when it was bought.
"""

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date
from typing import Literal
from uuid import UUID

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.dates import add_months, month_end
from family_api.db.models.credit_card import CreditCard, CreditCardPurchase
from family_api.db.models.debt import DebtPayment
from family_api.db.models.household import HouseholdMember
from family_api.db.models.plan import PlanLine, PlanSection, Subcategory
from family_api.db.models.savings import SavingsEntry, SavingsGoal
from family_api.db.models.seeded import Category
from family_api.db.models.transaction import Transaction
from family_api.services import modules as module_service
from family_api.services import plan as plan_service
from family_api.services import plan_debts
from family_api.services import savings as savings_service
from family_api.services.plan_debts import DebtLine
from family_api.services.plan_links import home_month, is_active, month_of, takes

MovementSource = Literal[
    "transaction", "card_purchase", "debt_payment", "card_payment", "savings_entry"
]
LineSource = Literal["plan", "debt", "card", "goal"]

# A warning shows from nine tenths of what was planned.
NEAR_BP = 9_000


@dataclass(frozen=True)
class Movement:
    source: MovementSource
    id: UUID
    kind: str
    name: str
    amount_minor: int
    occurred_on: date
    payment_method: str | None
    category_id: UUID | None = None
    category_name: str | None = None
    subcategory_id: UUID | None = None
    subcategory_name: str | None = None
    line_id: UUID | None = None
    month: date | None = None


@dataclass(frozen=True)
class GoalFigures:
    id: UUID
    name: str
    target_minor: int
    balance_minor: int


@dataclass(frozen=True)
class LineFigures:
    source: LineSource
    source_id: UUID
    section_kind: str
    name: str
    planned_minor: int
    real_minor: int
    # What it takes from, or brings to, what is left.
    effective_minor: int
    remaining_minor: int
    over_minor: int
    used_bp: int
    counted_minor: int
    due_on: date | None
    done: bool
    done_on: date | None
    late: bool
    is_estimate: bool
    movements: list[Movement]
    line: PlanLine | None = None
    category_name: str | None = None
    category_icon: str | None = None
    subcategory_name: str | None = None
    goal: GoalFigures | None = None

    @property
    def near(self) -> bool:
        return self.used_bp >= NEAR_BP


@dataclass(frozen=True)
class SectionFigures:
    id: UUID
    name: str
    kind: str
    total_minor: int
    lines: list[LineFigures]


@dataclass(frozen=True)
class MonthPlan:
    month: date
    today: date
    # The first month with a plan; nothing before it was planned.
    starts_month: date | None
    sections: list[SectionFigures] = field(default_factory=list)
    unplanned: list[Movement] = field(default_factory=list)
    unplanned_income_minor: int = 0
    unplanned_expenses_minor: int = 0
    left_minor: int = 0
    done_count: int = 0
    total_count: int = 0
    pending_minor: int = 0
    next: LineFigures | None = None


# --- Movements ------------------------------------------------------------


async def _movements(
    session: AsyncSession, member_id: UUID, month: date
) -> list[Movement]:
    """Those that may belong to the month: the ones placed in it, and the ones
    of its dates or of the month before, when a salary for this one arrives."""
    start, end = add_months(month, -1), month_end(month)
    found = []
    transactions = await session.execute(
        select(Transaction, Category.name, Subcategory.name)
        .join(Category, Category.id == Transaction.category_id)
        .outerjoin(Subcategory, Subcategory.id == Transaction.subcategory_id)
        .where(
            Transaction.member_id == member_id,
            or_(
                Transaction.plan_month == month,
                and_(
                    Transaction.plan_month.is_(None),
                    Transaction.occurred_on >= start,
                    Transaction.occurred_on <= end,
                ),
            ),
        )
    )
    for row, category, subcategory in transactions:
        found.append(
            Movement(
                "transaction", row.id, row.kind,
                (row.name or "").strip() or subcategory or category,
                row.amount_minor, row.occurred_on, row.payment_method, row.category_id, category,
                row.subcategory_id, subcategory, row.plan_line_id, row.plan_month,
            )
        )
    purchases = await session.execute(
        select(CreditCardPurchase, Category.name, Subcategory.name)
        .join(CreditCard, CreditCard.id == CreditCardPurchase.card_id)
        .outerjoin(Category, Category.id == CreditCardPurchase.category_id)
        .outerjoin(Subcategory, Subcategory.id == CreditCardPurchase.subcategory_id)
        .where(
            CreditCard.member_id == member_id,
            # The rest counts when the card is paid.
            CreditCardPurchase.kind == "purchase",
            CreditCardPurchase.installments_total.is_(None),
            or_(
                CreditCardPurchase.plan_month == month,
                and_(
                    CreditCardPurchase.plan_month.is_(None),
                    CreditCardPurchase.purchased_on >= month,
                    CreditCardPurchase.purchased_on <= end,
                ),
            ),
        )
    )
    for purchase, category, subcategory in purchases:
        found.append(
            Movement(
                "card_purchase", purchase.id, "expense", purchase.description,
                purchase.amount_minor, purchase.purchased_on, "card", purchase.category_id,
                category, purchase.subcategory_id, subcategory, purchase.plan_line_id,
                purchase.plan_month,
            )
        )
    return sorted(found, key=lambda m: (m.occurred_on, m.id))


@dataclass(frozen=True)
class _Candidate:
    line: PlanLine
    kind: str


def _place(
    movement: Movement, candidates: Sequence[_Candidate]
) -> tuple[PlanLine | None, date]:
    """The line the member chose or, without one, the only one that fits. Two
    that fit are left for the member to choose between."""
    own_month = movement.month or month_of(movement.occurred_on)

    def month_in(line: PlanLine) -> date:
        return movement.month or home_month(line, movement.occurred_on)

    fitting = [
        c for c in candidates
        if takes(c.kind, c.line, movement.kind) and is_active(c.line, month_in(c.line))
    ]
    for candidate in fitting:
        if candidate.line.id == movement.line_id:
            return candidate.line, month_in(candidate.line)
    same_subcategory = [
        c.line for c in fitting
        if movement.subcategory_id and c.line.subcategory_id == movement.subcategory_id
    ]
    # Sharing a category is not enough to call a bill paid.
    same_category = [
        c.line for c in fitting
        if c.kind != "bill"
        and c.line.subcategory_id is None
        and c.line.category_id == movement.category_id
    ]
    for lines in (same_subcategory, same_category):
        if len(lines) == 1:
            return lines[0], month_in(lines[0])
        if lines:
            break
    return None, own_month


# --- Lines ----------------------------------------------------------------


def _due_on(line: PlanLine, month: date) -> date | None:
    if line.due_day is None:
        return None
    on = add_months(month, -1) if line.counts_next_month else month
    return on.replace(day=min(line.due_day, month_end(on).day))


def _bp(real: int, planned: int) -> int:
    return real * 10_000 // planned if planned else 0


def _planned_line(
    line: PlanLine, kind: str, month: date, today: date, movements: list[Movement],
    category: Category | None, subcategory: str | None, goal: GoalFigures | None,
) -> LineFigures:
    planned = line.amount_minor
    real = sum(m.amount_minor for m in movements)
    done = {"spend": False, "save": real >= planned}.get(kind, bool(movements))
    effective = real if done else max(planned, real)
    due_on = _due_on(line, month)
    return LineFigures(
        source="plan", source_id=line.id, section_kind=kind, name=line.name,
        planned_minor=planned, real_minor=real, effective_minor=effective,
        remaining_minor=0 if done else max(planned - real, 0),
        over_minor=max(real - planned, 0), used_bp=_bp(real, planned), counted_minor=0,
        due_on=due_on, done=done,
        done_on=movements[-1].occurred_on if done and movements else None,
        late=kind == "bill" and not done and due_on is not None and due_on < today,
        is_estimate=False, movements=movements, line=line,
        category_name=category.name if category else None,
        category_icon=category.icon if category else None,
        subcategory_name=subcategory, goal=goal,
    )


def _debt_line(debt: DebtLine, today: date) -> LineFigures:
    source: MovementSource = "debt_payment" if debt.source == "debt" else "card_payment"
    movements = [
        Movement(
            source, p.id, "expense", debt.name, p.amount_minor, p.paid_on,
            p.payment_method if isinstance(p, DebtPayment) else None,
        )
        for p in debt.payments
    ]
    real = sum(m.amount_minor for m in movements)
    done = bool(movements) and real >= debt.planned_minor
    gross = real if done else debt.planned_minor
    return LineFigures(
        source=debt.source, source_id=debt.source_id, section_kind="debt", name=debt.name,
        planned_minor=debt.planned_minor, real_minor=real,
        effective_minor=max(gross - debt.counted_minor, 0),
        remaining_minor=0 if done else debt.planned_minor - real,
        over_minor=max(real - debt.planned_minor, 0), used_bp=_bp(real, debt.planned_minor),
        counted_minor=debt.counted_minor, due_on=debt.due_on, done=done,
        done_on=movements[-1].occurred_on if done else None,
        late=not done and debt.due_on is not None and debt.due_on < today,
        is_estimate=debt.is_estimate, movements=movements,
    )


def _goal_line(goal: GoalFigures, movements: list[Movement]) -> LineFigures:
    """Saved without being in the plan: money gone all the same."""
    real = sum(m.amount_minor for m in movements)
    return LineFigures(
        source="goal", source_id=goal.id, section_kind="save", name=goal.name,
        planned_minor=0, real_minor=real, effective_minor=real, remaining_minor=0,
        over_minor=0, used_bp=0, counted_minor=0, due_on=None, done=True,
        done_on=movements[-1].occurred_on, late=False, is_estimate=False,
        movements=movements, goal=goal,
    )


async def _deposits(
    session: AsyncSession, member_id: UUID, month: date
) -> dict[UUID, list[Movement]]:
    rows = await session.execute(
        select(SavingsEntry, SavingsGoal.name)
        .join(SavingsGoal, SavingsGoal.id == SavingsEntry.goal_id)
        .where(
            SavingsGoal.member_id == member_id,
            SavingsEntry.kind == "deposit",
            SavingsEntry.occurred_on >= month,
            SavingsEntry.occurred_on <= month_end(month),
        )
        .order_by(SavingsEntry.occurred_on, SavingsEntry.id)
    )
    found: dict[UUID, list[Movement]] = {}
    for entry, goal in rows:
        found.setdefault(entry.goal_id, []).append(
            Movement(
                "savings_entry", entry.id, "expense", goal, entry.amount_minor,
                entry.occurred_on, None,
            )
        )
    return found


@dataclass(frozen=True)
class _OwnLines:
    """What the member wrote, with what happened to it."""

    sections: list[PlanSection]
    starts_month: date | None
    lines: dict[UUID, list[LineFigures]]
    unplanned: list[Movement]


async def _own_lines(
    session: AsyncSession, member: HouseholdMember, month: date, today: date
) -> _OwnLines:
    sections = await plan_service.list_sections(session, member.id)
    every_line = await plan_service.list_lines(session, member.id)
    kinds = {section.id: section.kind for section in sections}
    candidates = [_Candidate(line, kinds[line.section_id]) for line in every_line]

    placed: dict[UUID, list[Movement]] = {}
    unplanned = []
    for movement in await _movements(session, member.id, month):
        line, belongs_to = _place(movement, candidates)
        if belongs_to != month:
            continue
        if line is None:
            unplanned.append(movement)
        else:
            placed.setdefault(line.id, []).append(movement)

    active = [line for line in every_line if is_active(line, month)]
    categories = {
        c.id: c for c in await session.scalars(
            select(Category).where(Category.id.in_({x.category_id for x in active}))
        )
    }
    subcategories = {
        s.id: s.name for s in await plan_service.list_subcategories(session, member)
    }
    goals = {
        goal.id: GoalFigures(goal.id, goal.name, goal.target_amount_minor, balance)
        for goal, balance in await savings_service.list_goals_with_balances(session, member.id)
    }
    deposits = await _deposits(session, member.id, month)
    saving = [line for line in active if kinds[line.section_id] == "save"]
    for line in saving:
        if line.goal_id is not None and line.goal_id in deposits:
            placed[line.id] = deposits.pop(line.goal_id)
    for line in saving:
        # One without a goal takes whatever no other claims.
        if line.goal_id is None and deposits:
            rest = [movement for group in deposits.values() for movement in group]
            placed[line.id] = sorted(rest, key=lambda m: (m.occurred_on, m.id))
            deposits = {}

    lines: dict[UUID, list[LineFigures]] = {section.id: [] for section in sections}
    for line in sorted(
        active, key=lambda x: (not x.counts_next_month, x.due_day or 32, x.position)
    ):
        lines[line.section_id].append(
            _planned_line(
                line, kinds[line.section_id], month, today, placed.get(line.id, []),
                categories.get(line.category_id) if line.category_id else None,
                subcategories.get(line.subcategory_id) if line.subcategory_id else None,
                goals.get(line.goal_id) if line.goal_id else None,
            )
        )
    first = _first_of(sections, "save")
    if first is not None:
        lines[first] += [
            _goal_line(goals[goal_id], movements)
            for goal_id, movements in deposits.items() if goal_id in goals
        ]
    return _OwnLines(
        sections, min((line.starts_month for line in every_line), default=None),
        lines, unplanned,
    )


def _first_of(sections: Sequence[PlanSection], kind: str) -> UUID | None:
    return next((section.id for section in sections if section.kind == kind), None)


async def month_plan(
    session: AsyncSession, member: HouseholdMember, month: date, today: date
) -> MonthPlan:
    own = await _own_lines(session, member, month, today)
    if own.starts_month is None:
        return MonthPlan(month, today, None)
    debts = _first_of(own.sections, "debt")
    if debts is not None:
        own.lines[debts] = [
            _debt_line(line, today)
            for line in await plan_debts.debt_lines(
                session, member.id, month, today, own.starts_month,
                await module_service.disabled_for(session, member),
            )
        ]

    income = sum(m.amount_minor for m in own.unplanned if m.kind == "income")
    expenses = sum(m.amount_minor for m in own.unplanned if m.kind == "expense")
    extra = {
        _first_of(own.sections, "income"): income, _first_of(own.sections, "spend"): expenses
    }
    sections = [
        SectionFigures(
            section.id, section.name, section.kind,
            sum(line.effective_minor for line in own.lines[section.id])
            + extra.get(section.id, 0),
            own.lines[section.id],
        )
        for section in own.sections
    ]
    # What gets done or not. Spending day to day never is, nor what was not planned.
    steps = [
        line for section in sections for line in section.lines
        if line.section_kind != "spend" and (line.planned_minor or line.source != "goal")
    ]
    pending = [line for line in steps if not line.done and line.section_kind != "income"]
    return MonthPlan(
        month=month, today=today, starts_month=own.starts_month, sections=sections,
        unplanned=own.unplanned, unplanned_income_minor=income,
        unplanned_expenses_minor=expenses,
        left_minor=sum(s.total_minor if s.kind == "income" else -s.total_minor for s in sections),
        done_count=sum(line.done for line in steps), total_count=len(steps),
        pending_minor=sum(line.remaining_minor for line in pending),
        next=min(
            (line for line in pending if line.due_on is not None),
            key=lambda line: (line.due_on or date.max, line.name), default=None,
        ),
    )


async def spending_lines(
    session: AsyncSession, member: HouseholdMember, today: date
) -> list[LineFigures]:
    """This month's day-to-day spending, for the notices."""
    own = await _own_lines(session, member, month_of(today), today)
    return [
        line for lines in own.lines.values() for line in lines
        if line.section_kind == "spend" and line.line and not line.line.is_reserved
    ]


async def left_with(
    session: AsyncSession, member: HouseholdMember, month: date, today: date,
    income_minor: int, out_minor: int,
) -> tuple[int, int]:
    """What a plan not saved yet would leave, and what the debts take from it."""
    owed = sum(
        _debt_line(line, today).effective_minor
        for line in await plan_debts.debt_lines(
            session, member.id, month, today, month,
            await module_service.disabled_for(session, member),
        )
    )
    return income_minor - out_minor - owed, owed
