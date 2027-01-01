"""A person's own money, sheet by sheet. Everything here hangs from `member`."""

from collections import defaultdict
from collections.abc import Iterable
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.budget import CategoryBudget
from family_api.db.models.credit_card import (
    CreditCard,
    CreditCardPayment,
    CreditCardPurchase,
    CreditCardStatement,
)
from family_api.db.models.debt import Debt, DebtPayment
from family_api.db.models.household import HouseholdMember
from family_api.db.models.plan import PlanLine, PlanSection, Subcategory
from family_api.db.models.recurring import RecurringRule, RecurringRuleCategory
from family_api.db.models.savings import SavingsEntry, SavingsGoal
from family_api.db.models.seeded import Category
from family_api.db.models.transaction import Transaction
from family_api.db.models.transaction_category import TransactionCategory
from family_api.periods import today_in
from family_api.services import export_labels as labels
from family_api.services.credit_cards import ensure_statements_current
from family_api.services.workbook import Money, Sheet


def _joined(links: Iterable[Any]) -> dict[UUID, str]:
    """(owner, category name) pairs, in order, as one text for each owner."""
    found: dict[UUID, list[str]] = defaultdict(list)
    for owner, name in links:
        found[owner].append(name)
    return {owner: ", ".join(names) for owner, names in found.items()}


async def _movements(session: AsyncSession, member: HouseholdMember, currency: str) -> Sheet:
    categories = _joined(await session.execute(
        select(TransactionCategory.transaction_id, Category.name)
        .join(Category, Category.id == TransactionCategory.category_id)
        .join(Transaction, Transaction.id == TransactionCategory.transaction_id)
        .where(Transaction.member_id == member.id)
        .order_by(TransactionCategory.id)
    ))
    rows = await session.execute(
        select(Transaction, Category.name, Subcategory.name)
        .join(Category, Category.id == Transaction.category_id)
        .outerjoin(Subcategory, Subcategory.id == Transaction.subcategory_id)
        .where(Transaction.member_id == member.id)
        .order_by(Transaction.occurred_on.desc(), Transaction.id.desc())
    )
    return Sheet(
        "Movimientos",
        (
            "Fecha", "Tipo", "Nombre", "Categorías", "Subcategoría", "Monto",
            "Método de pago", "Origen", "Recurrente", "Nota",
        ),
        [
            (
                one.occurred_on, labels.KIND[one.kind], one.name,
                categories.get(one.id, category), subcategory,
                Money(one.amount_minor, currency), labels.PAYMENT_METHOD[one.payment_method],
                labels.SOURCE[one.source], one.is_recurring or one.recurring_on is not None,
                one.note,
            )
            for one, category, subcategory in rows
        ],
    )


async def _recurring(session: AsyncSession, member: HouseholdMember, currency: str) -> Sheet:
    categories = _joined(await session.execute(
        select(RecurringRuleCategory.rule_id, Category.name)
        .join(Category, Category.id == RecurringRuleCategory.category_id)
        .join(RecurringRule, RecurringRule.id == RecurringRuleCategory.rule_id)
        .where(RecurringRule.member_id == member.id)
        .order_by(RecurringRuleCategory.position)
    ))
    rules = await session.scalars(
        select(RecurringRule)
        .where(RecurringRule.member_id == member.id)
        .order_by(RecurringRule.next_on, RecurringRule.id)
    )
    return Sheet(
        "Recurrentes",
        (
            "Tipo", "Nombre", "Categorías", "Monto", "Frecuencia", "Empezó", "Próxima fecha",
            "Activo", "Método de pago", "Nota",
        ),
        [
            (
                labels.KIND[rule.kind], rule.name, categories.get(rule.id),
                Money(rule.amount_minor, currency), labels.FREQUENCY[rule.frequency],
                rule.starts_on, rule.next_on, rule.is_active,
                labels.PAYMENT_METHOD[rule.payment_method], rule.note,
            )
            for rule in rules
        ],
    )


async def _budgets(session: AsyncSession, member: HouseholdMember, currency: str) -> Sheet:
    rows = await session.execute(
        select(Category.name, CategoryBudget.amount_minor)
        .join(Category, Category.id == CategoryBudget.category_id)
        .where(CategoryBudget.member_id == member.id)
        .order_by(Category.name)
    )
    return Sheet(
        "Presupuestos", ("Categoría", "Límite al mes"),
        [(name, Money(amount, currency)) for name, amount in rows],
    )


async def _plan(session: AsyncSession, member: HouseholdMember, currency: str) -> Sheet:
    rows = await session.execute(
        select(PlanSection, PlanLine, Category.name, Subcategory.name, SavingsGoal.name)
        .outerjoin(PlanLine, PlanLine.section_id == PlanSection.id)
        .outerjoin(Category, Category.id == PlanLine.category_id)
        .outerjoin(Subcategory, Subcategory.id == PlanLine.subcategory_id)
        .outerjoin(SavingsGoal, SavingsGoal.id == PlanLine.goal_id)
        .where(PlanSection.member_id == member.id)
        .order_by(PlanSection.position, PlanLine.position, PlanLine.starts_month)
    )
    return Sheet(
        "Plan del mes",
        (
            "Grupo", "Tipo", "Nombre", "Monto", "Día", "Desde", "Hasta", "Solo en los meses",
            "Categoría", "Subcategoría", "Meta de ahorro", "Para el mes siguiente", "Reservado",
        ),
        [
            (section.name, labels.PLAN_KIND[section.kind], *(None,) * 11)
            if line is None
            else (
                section.name, labels.PLAN_KIND[section.kind], line.name,
                Money(line.amount_minor, currency), line.due_day, line.starts_month,
                line.ends_month, ", ".join(str(month) for month in line.months or ()) or None,
                category, subcategory, goal, line.counts_next_month, line.is_reserved,
            )
            for section, line, category, subcategory, goal in rows
        ],
    )


async def _subcategories(session: AsyncSession, member: HouseholdMember) -> Sheet:
    rows = await session.execute(
        select(Category.name, Subcategory.name)
        .join(Category, Category.id == Subcategory.category_id)
        .where(Subcategory.member_id == member.id)
        .order_by(Category.name, Subcategory.name)
    )
    return Sheet("Subcategorías", ("Categoría", "Subcategoría"), [tuple(row) for row in rows])


async def _cards(
    session: AsyncSession, member: HouseholdMember, currency: str, timezone: str
) -> list[Sheet]:
    cards = (await session.scalars(
        select(CreditCard)
        .where(CreditCard.member_id == member.id)
        .order_by(CreditCard.nickname, CreditCard.id)
    )).all()
    for card in cards:
        if card.status == "active":
            # As on opening it: the last cut-off may not have its statement yet.
            await ensure_statements_current(session, card, today_in(timezone))
    names = {card.id: card.nickname for card in cards}

    def money(amount: int | None) -> Money | None:
        return None if amount is None else Money(amount, currency)

    purchases = await session.execute(
        select(CreditCardPurchase, Category.name, Subcategory.name)
        .outerjoin(Category, Category.id == CreditCardPurchase.category_id)
        .outerjoin(Subcategory, Subcategory.id == CreditCardPurchase.subcategory_id)
        .where(CreditCardPurchase.card_id.in_(names))
        .order_by(CreditCardPurchase.purchased_on.desc(), CreditCardPurchase.id.desc())
    )
    payments = await session.scalars(
        select(CreditCardPayment)
        .where(CreditCardPayment.card_id.in_(names))
        .order_by(CreditCardPayment.paid_on.desc(), CreditCardPayment.id.desc())
    )
    statements = await session.scalars(
        select(CreditCardStatement)
        .where(CreditCardStatement.card_id.in_(names))
        .order_by(CreditCardStatement.cycle_ends_on.desc(), CreditCardStatement.id)
    )
    return [
        Sheet(
            "Tarjetas",
            (
                "Nombre", "Banco", "Últimos 4 dígitos", "Vence", "Cupo", "Interés mensual %",
                "Día de corte", "Días para pagar", "Cuota de manejo", "Estado",
            ),
            [
                (
                    card.nickname, card.bank_label, card.last_four, card.expires,
                    money(card.credit_limit_minor), card.interest_rate_monthly_pct,
                    card.statement_cutoff_day, card.payment_due_days,
                    money(card.management_fee_minor), labels.CARD_STATUS[card.status],
                )
                for card in cards
            ],
        ),
        Sheet(
            "Compras con tarjeta",
            (
                "Fecha", "Tarjeta", "Tipo", "Descripción", "Categoría", "Subcategoría", "Monto",
                "Número de cuotas", "Valor de la cuota", "Primera cuota",
            ),
            [
                (
                    one.purchased_on, names[one.card_id], labels.CARD_ENTRY[one.kind],
                    one.description, category, subcategory, money(one.amount_minor),
                    one.installments_total, money(one.installment_amount_minor),
                    one.first_installment_on,
                )
                for one, category, subcategory in purchases
            ],
        ),
        Sheet(
            "Pagos de tarjeta", ("Fecha", "Tarjeta", "Monto", "Nota"),
            [
                (one.paid_on, names[one.card_id], money(one.amount_minor), one.note)
                for one in payments
            ],
        ),
        Sheet(
            "Extractos",
            (
                "Tarjeta", "Desde", "Hasta", "Saldo anterior", "Compras", "Cuotas del mes",
                "Intereses", "Cargos", "Pagos", "Saldo del extracto", "Saldo a favor",
                "Pago mínimo", "Pagar antes de", "Mínimo según el banco", "Total según el banco",
                "Fecha según el banco",
            ),
            [
                (
                    names[one.card_id], one.cycle_starts_on, one.cycle_ends_on,
                    money(one.opening_balance_minor), money(one.purchases_total_minor),
                    money(one.installments_due_minor), money(one.interest_charged_minor),
                    money(one.fees_total_minor), money(one.payments_total_minor),
                    money(one.closing_balance_minor), money(one.credit_balance_minor),
                    money(one.minimum_payment_minor), one.payment_due_on,
                    money(one.confirmed_minimum_minor), money(one.confirmed_total_minor),
                    one.confirmed_due_on,
                )
                for one in statements
            ],
        ),
    ]


async def _debts(session: AsyncSession, member: HouseholdMember, currency: str) -> list[Sheet]:
    debts = (await session.scalars(
        select(Debt).where(Debt.member_id == member.id).order_by(Debt.name, Debt.id)
    )).all()
    names = {debt.id: debt.name or debt.creditor_label for debt in debts}
    payments = (await session.scalars(
        select(DebtPayment)
        .where(DebtPayment.debt_id.in_(names))
        .order_by(DebtPayment.paid_on.desc(), DebtPayment.id.desc())
    )).all()
    owed = {debt.id: debt.principal_minor for debt in debts}
    for payment in payments:
        owed[payment.debt_id] -= payment.amount_minor

    def money(amount: int | None) -> Money | None:
        return None if amount is None else Money(amount, currency)

    return [
        Sheet(
            "Deudas",
            (
                "Nombre", "A quién", "Tipo", "Valor inicial", "Saldo pendiente",
                "Interés anual %", "Día de pago", "Número de cuotas", "Valor de la cuota",
                "Primera cuota", "Pago mínimo", "Estado",
            ),
            [
                (
                    debt.name, debt.creditor_label, labels.CREDITOR[debt.creditor_type],
                    money(debt.principal_minor), money(owed[debt.id]),
                    debt.annual_interest_rate, debt.due_day, debt.installments_total,
                    money(debt.installment_amount_minor), debt.first_installment_on,
                    money(debt.minimum_payment_minor), labels.DEBT_STATUS[debt.status],
                )
                for debt in debts
            ],
        ),
        Sheet(
            "Abonos a deudas", ("Fecha", "Deuda", "Monto", "Método de pago", "Nota"),
            [
                (
                    one.paid_on, names[one.debt_id], money(one.amount_minor),
                    labels.PAYMENT_METHOD[one.payment_method], one.note,
                )
                for one in payments
            ],
        ),
    ]


async def _savings(session: AsyncSession, member: HouseholdMember, currency: str) -> list[Sheet]:
    goals = (await session.scalars(
        select(SavingsGoal)
        .where(SavingsGoal.member_id == member.id)
        .order_by(SavingsGoal.name, SavingsGoal.id)
    )).all()
    names = {goal.id: goal.name for goal in goals}
    entries = (await session.scalars(
        select(SavingsEntry)
        .where(SavingsEntry.goal_id.in_(names))
        .order_by(SavingsEntry.occurred_on.desc(), SavingsEntry.id.desc())
    )).all()
    saved = dict.fromkeys(names, 0)
    for entry in entries:
        saved[entry.goal_id] += (
            entry.amount_minor if entry.kind == "deposit" else -entry.amount_minor
        )
    return [
        Sheet(
            "Ahorros",
            (
                "Nombre", "Meta", "Ahorrado", "Fecha límite", "Prioridad", "Usado el",
                "Archivado",
            ),
            [
                (
                    goal.name, Money(goal.target_amount_minor, currency),
                    Money(saved[goal.id], currency), goal.target_date,
                    labels.SAVINGS_PRIORITY[goal.priority], goal.used_on,
                    goal.archived_at is not None,
                )
                for goal in goals
            ],
        ),
        Sheet(
            "Movimientos de ahorro", ("Fecha", "Ahorro", "Tipo", "Monto", "Nota"),
            [
                (
                    one.occurred_on, names[one.goal_id], labels.SAVINGS_ENTRY[one.kind],
                    Money(one.amount_minor, currency), one.note,
                )
                for one in entries
            ],
        ),
    ]


async def finance_sheets(
    session: AsyncSession, member: HouseholdMember, currency: str, timezone: str
) -> list[Sheet]:
    return [
        await _movements(session, member, currency),
        await _recurring(session, member, currency),
        await _budgets(session, member, currency),
        await _plan(session, member, currency),
        await _subcategories(session, member),
        *await _cards(session, member, currency, timezone),
        *await _debts(session, member, currency),
        *await _savings(session, member, currency),
    ]
