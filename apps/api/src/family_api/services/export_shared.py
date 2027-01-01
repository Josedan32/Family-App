"""What a person did with their household, and what it already shows them.

Contributions and household expenses are everyone's (docs/visibility-rules.md
§5.2 and §5.3), so the ones of the current household are all here. Of a
household they left, only what names them. Loans, only as a party to them: the
ones of two other members depend on a setting that can change tomorrow, and a
file cannot.
"""

from collections.abc import Collection
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from family_api.db.models.chore import (
    Chore,
    ChoreAssignment,
    EffortAdjustment,
    MemberAbsence,
)
from family_api.db.models.contribution import Contribution, ContributionPeriod, ContributionPledge
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.household_expense import HouseholdExpense
from family_api.db.models.loan import MemberLoan, MemberLoanPayment
from family_api.db.models.seeded import Category
from family_api.db.models.user import User
from family_api.services import export_labels as labels
from family_api.services.workbook import Money, Sheet

_POT = "El fondo del hogar"


async def _contributions(
    session: AsyncSession, mine: Collection[UUID], current: UUID | None
) -> list[Sheet]:
    paid = await session.execute(
        select(Contribution, ContributionPeriod.period_month, Household, User.display_name)
        .join(ContributionPeriod, ContributionPeriod.id == Contribution.period_id)
        .join(Household, Household.id == Contribution.household_id)
        .join(HouseholdMember, HouseholdMember.id == Contribution.member_id)
        .join(User, User.id == HouseholdMember.user_id)
        .where(or_(Contribution.member_id.in_(mine), Contribution.household_id == current))
        .order_by(Contribution.paid_on.desc(), Contribution.id.desc())
    )
    expected = await session.execute(
        select(ContributionPledge.expected_amount_minor, ContributionPeriod, Household)
        .join(ContributionPeriod, ContributionPeriod.id == ContributionPledge.period_id)
        .join(Household, Household.id == ContributionPeriod.household_id)
        .where(ContributionPledge.member_id.in_(mine))
        .order_by(ContributionPeriod.period_month.desc())
    )
    return [
        Sheet(
            "Aportes", ("Fecha", "Mes", "Miembro", "Monto", "En especie", "Nota", "Hogar"),
            [
                (
                    one.paid_on, month.strftime("%Y-%m"), name,
                    Money(one.amount_minor, home.currency), one.in_kind, one.note, home.name,
                )
                for one, month, home, name in paid
            ],
        ),
        Sheet(
            "Mis cuotas esperadas", ("Mes", "Cuota esperada", "Meta del hogar", "Hogar"),
            [
                (
                    period.period_month.strftime("%Y-%m"), Money(amount, home.currency),
                    Money(period.goal_amount_minor, home.currency), home.name,
                )
                for amount, period, home in expected
            ],
        ),
    ]


async def _household_expenses(
    session: AsyncSession, mine: Collection[UUID], current: UUID | None
) -> Sheet:
    rows = await session.execute(
        select(HouseholdExpense, Category.name, Household, User.display_name)
        .join(Category, Category.id == HouseholdExpense.category_id)
        .join(Household, Household.id == HouseholdExpense.household_id)
        .outerjoin(HouseholdMember, HouseholdMember.id == HouseholdExpense.paid_by_member_id)
        .outerjoin(User, User.id == HouseholdMember.user_id)
        .where(
            or_(
                HouseholdExpense.paid_by_member_id.in_(mine),
                HouseholdExpense.household_id == current,
            )
        )
        .order_by(HouseholdExpense.occurred_on.desc(), HouseholdExpense.id.desc())
    )
    return Sheet(
        "Gastos del hogar",
        ("Fecha", "Nombre", "Categoría", "Monto", "Pagado con", "Nota", "Hogar"),
        [
            (
                one.occurred_on, one.name, category, Money(one.amount_minor, home.currency),
                payer or _POT, one.note, home.name,
            )
            for one, category, home, payer in rows
        ],
    )


async def _loans(session: AsyncSession, mine: Collection[UUID]) -> list[Sheet]:
    lending, lender, borrowing, borrower = (
        aliased(HouseholdMember), aliased(User), aliased(HouseholdMember), aliased(User),
    )
    party = or_(MemberLoan.lender_member_id.in_(mine), MemberLoan.borrower_member_id.in_(mine))
    paid = (
        select(func.coalesce(func.sum(MemberLoanPayment.amount_minor), 0))
        .where(MemberLoanPayment.loan_id == MemberLoan.id)
        .scalar_subquery()
    )
    loans = (await session.execute(
        select(
            MemberLoan, Household, lender.display_name, borrower.display_name,
            MemberLoan.amount_minor - paid,
        )
        .join(Household, Household.id == MemberLoan.household_id)
        .join(lending, lending.id == MemberLoan.lender_member_id)
        .join(lender, lender.id == lending.user_id)
        .join(borrowing, borrowing.id == MemberLoan.borrower_member_id)
        .join(borrower, borrower.id == borrowing.user_id)
        .where(party)
        .order_by(MemberLoan.lent_on.desc(), MemberLoan.id.desc())
    )).all()
    between = {
        loan.id: (home.currency, lent_by, lent_to) for loan, home, lent_by, lent_to, _ in loans
    }
    payments = await session.scalars(
        select(MemberLoanPayment)
        .where(MemberLoanPayment.loan_id.in_(between))
        .order_by(MemberLoanPayment.paid_on.desc(), MemberLoanPayment.id.desc())
    )
    return [
        Sheet(
            "Préstamos familiares",
            (
                "Fecha", "Quién presta", "Quién recibe", "Monto", "Saldo pendiente",
                "Pagar antes de", "Estado", "Nota", "Hogar",
            ),
            [
                (
                    loan.lent_on, lent_by, lent_to, Money(loan.amount_minor, home.currency),
                    # Cancelling forgives what was still owed.
                    Money(0 if loan.status == "cancelled" else left, home.currency),
                    loan.due_on, labels.LOAN_STATUS[loan.status], loan.note, home.name,
                )
                for loan, home, lent_by, lent_to, left in loans
            ],
        ),
        Sheet(
            "Abonos a préstamos", ("Fecha", "Quién presta", "Quién recibe", "Monto"),
            [
                (one.paid_on, *between[one.loan_id][1:],
                 Money(one.amount_minor, between[one.loan_id][0]))
                for one in payments
            ],
        ),
    ]


async def _chores(session: AsyncSession, mine: Collection[UUID]) -> list[Sheet]:
    assigned = await session.execute(
        select(ChoreAssignment, Chore.name)
        .join(Chore, Chore.id == ChoreAssignment.chore_id)
        .where(ChoreAssignment.member_id.in_(mine))
        .order_by(ChoreAssignment.due_on.desc(), Chore.name)
    )
    absences = await session.scalars(
        select(MemberAbsence)
        .where(MemberAbsence.member_id.in_(mine))
        .order_by(MemberAbsence.starts_on.desc())
    )
    adjustments = await session.scalars(
        select(EffortAdjustment)
        .where(EffortAdjustment.member_id.in_(mine))
        .order_by(EffortAdjustment.created_at.desc())
    )
    return [
        Sheet(
            "Tareas", ("Fecha", "Tarea", "Estado", "Esfuerzo"),
            [
                (one.due_on, name, labels.CHORE_STATUS[one.status], one.effort_points)
                for one, name in assigned
            ],
        ),
        Sheet(
            "Ausencias", ("Desde", "Hasta", "Motivo"),
            [(one.starts_on, one.ends_on, one.reason) for one in absences],
        ),
        Sheet(
            "Ajustes de esfuerzo", ("Puntos", "Motivo"),
            [(one.points, one.reason) for one in adjustments],
        ),
    ]


async def shared_sheets(
    session: AsyncSession, mine: Collection[UUID], current: UUID | None
) -> list[Sheet]:
    """`mine` are all their memberships; `current`, the household they are in now."""
    return [
        *await _contributions(session, mine, current),
        await _household_expenses(session, mine, current),
        *await _loans(session, mine),
        *await _chores(session, mine),
    ]
