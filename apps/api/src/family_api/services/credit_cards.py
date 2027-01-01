"""Credit card CRUD and statement orchestration.

Statement generation is the one non-obvious piece: `ensure_statements_current`
is idempotent (Task 5 test 3) and must be called at the top of every read
path that touches a card, exactly like `debt_figures` is recomputed on every
read of a debt — nothing here is a background job.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.credit_card import (
    CreditCard,
    CreditCardPayment,
    CreditCardPurchase,
    CreditCardStatement,
)
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.seeded import Category
from family_api.errors import DomainError, NotFoundError
from family_api.ids import new_id
from family_api.periods import today_in
from family_api.services.credit_card_breakdowns import Entry, StatementBreakdown, break_down
from family_api.services.credit_card_plans import (
    Cycle,
    Installment,
    Plan,
    cycle_charge,
    deferred,
    installment,
    installments_billed,
    unbilled_capital,
)
from family_api.services.credit_card_statements import (
    BalanceFigures,
    compute_balance,
    compute_statement,
    next_cutoff_on_or_after,
    round_pct,
    unpaid_on_time,
)
from family_api.services.transactions import CategoryKindMismatchError

SHORTEST_CYCLE_DAYS = 20

# Rows written without the column count on their own date.
_PAYMENT_COUNTS_ON = func.coalesce(CreditCardPayment.counts_on, CreditCardPayment.paid_on)


class CreditCardHasActivityError(DomainError):
    type_slug = "credit_card_has_activity"
    status = 409
    title = "Elimina primero las compras y pagos registrados"


class PurchaseAlreadyBilledError(DomainError):
    type_slug = "purchase_already_billed"
    status = 409
    title = "Esta compra ya aparece en un extracto generado"


class PaymentAlreadyBilledError(DomainError):
    type_slug = "payment_already_billed"
    status = 409
    title = "Este pago ya aparece en un extracto generado"


class PayoffAmountTooLowError(DomainError):
    type_slug = "payoff_amount_too_low"
    status = 409
    title = "El pago no alcanza para cubrir toda la deuda de la tarjeta"


class CreditCardHasBalanceError(DomainError):
    type_slug = "credit_card_has_balance"
    status = 409
    title = "Paga toda la deuda antes de cancelar la tarjeta"


class StatementNotLatestError(DomainError):
    type_slug = "statement_not_latest"
    status = 409
    title = "Solo puedes confirmar las cifras del último extracto"


async def create_card(
    session: AsyncSession,
    member: HouseholdMember,
    nickname: str,
    bank_label: str,
    credit_limit_minor: int,
    interest_rate_monthly_pct: Decimal,
    minimum_payment_pct: Decimal,
    minimum_payment_floor_minor: int | None,
    statement_cutoff_day: int,
    payment_due_days: int,
    *,
    minimum_method: str = "installments",
    interest_from_purchase: bool = False,
    advance_rate_monthly_pct: Decimal | None = None,
    management_fee_minor: int | None = None,
    network: str | None = None,
    last_four: str | None = None,
    expires: str | None = None,
) -> CreditCard:
    card = CreditCard(
        id=new_id(), household_id=member.household_id, member_id=member.id,
        nickname=nickname, bank_label=bank_label, credit_limit_minor=credit_limit_minor,
        interest_rate_monthly_pct=interest_rate_monthly_pct,
        minimum_payment_pct=minimum_payment_pct,
        minimum_payment_floor_minor=minimum_payment_floor_minor,
        statement_cutoff_day=statement_cutoff_day, payment_due_days=payment_due_days,
        status="active", minimum_method=minimum_method,
        interest_from_purchase=interest_from_purchase,
        advance_rate_monthly_pct=advance_rate_monthly_pct,
        management_fee_minor=management_fee_minor,
        network=network, last_four=last_four, expires=expires,
    )
    session.add(card)
    await session.flush()
    return card


async def update_card(
    session: AsyncSession, member: HouseholdMember, card_id: UUID, changes: dict[str, Any]
) -> CreditCard:
    """New terms apply from the open cycle on: every cycle already past is
    closed first with the old ones."""
    card = await _get_owned_card(session, member, card_id)
    today = await _today(session, card.household_id)
    await ensure_statements_current(session, card, today)
    await _lock_card(session, card.id)
    if changes.get("status") == "cancelled":
        balance = (await card_figures(session, card, today)).balance
        if (
            balance.outstanding_minor
            or balance.current_cycle_balance_minor
            or balance.deferred_minor
        ):
            raise CreditCardHasBalanceError
    for name, value in changes.items():
        setattr(card, name, value)
    await session.flush()
    if "statement_cutoff_day" in changes:
        await _reschedule_first_installments(session, card)
    return card


async def _reschedule_first_installments(session: AsyncSession, card: CreditCard) -> None:
    """The date shown for a plan no statement has billed yet."""
    last = await latest_statement(session, card.id)
    purchases = await session.scalars(
        select(CreditCardPurchase).where(
            CreditCardPurchase.card_id == card.id,
            CreditCardPurchase.monthly_rate_pct.is_not(None),
            CreditCardPurchase.installments_total.is_not(None),
        )
    )
    for purchase in purchases:
        if last is None or purchase.counted_on > last.cycle_ends_on:
            purchase.first_installment_on = await _cutoff_counting(
                session, card, last, purchase.counted_on
            )
    await session.flush()


async def _get_owned_card(
    session: AsyncSession, member: HouseholdMember, card_id: UUID
) -> CreditCard:
    card = await session.scalar(
        select(CreditCard).where(CreditCard.id == card_id, CreditCard.member_id == member.id)
    )
    if card is None:
        raise NotFoundError
    return card


async def list_cards(session: AsyncSession, member_id: UUID) -> list[CreditCard]:
    return list(
        await session.scalars(
            select(CreditCard)
            .where(CreditCard.member_id == member_id, CreditCard.status != "cancelled")
            .order_by(CreditCard.nickname)
        )
    )


async def latest_statement(session: AsyncSession, card_id: UUID) -> CreditCardStatement | None:
    statement = await session.scalar(
        select(CreditCardStatement)
        .where(CreditCardStatement.card_id == card_id)
        .order_by(CreditCardStatement.cycle_starts_on.desc())
        .limit(1)
    )
    return statement


async def _timezone(session: AsyncSession, household_id: UUID) -> str:
    timezone = await session.scalar(
        select(Household.timezone).where(Household.id == household_id)
    )
    assert timezone is not None
    return timezone


async def _today(session: AsyncSession, household_id: UUID) -> date:
    return today_in(await _timezone(session, household_id))


async def _open_cycle_start(
    session: AsyncSession, card: CreditCard, last: CreditCardStatement | None
) -> date:
    """The day after the last statement or, before any, the household's day on
    which the card was created."""
    if last:
        return last.cycle_ends_on + timedelta(days=1)
    timezone = await _timezone(session, card.household_id)
    return card.created_at.astimezone(ZoneInfo(timezone)).date()


async def _lock_card(session: AsyncSession, card_id: UUID) -> None:
    await session.execute(
        select(CreditCard.id).where(CreditCard.id == card_id).with_for_update()
    )


async def _counting_day(
    session: AsyncSession, card: CreditCard, last: CreditCardStatement | None,
    entry_date: date, billed_next: bool,
) -> date:
    """An entry older than the open cycle counts in the open cycle: the ones
    before it are closed and never change (INV-D-14).

    Unless the bank's figures close that statement: they already include the
    entry, so it keeps its date and adds nothing. `billed_next` is for the one
    the bank left for the next statement."""
    starts_on = await _open_cycle_start(session, card, last)
    if last is not None and last.confirmed_at is not None and not billed_next:
        return entry_date
    return max(entry_date, starts_on)


async def _counts_on(
    session: AsyncSession, card: CreditCard, entry_date: date, billed_next: bool
) -> date:
    """The lock keeps the open cycle from closing before the entry is saved."""
    await _lock_card(session, card.id)
    last = await latest_statement(session, card.id)
    return await _counting_day(session, card, last, entry_date, billed_next)


async def _cutoff_counting(
    session: AsyncSession, card: CreditCard, last: CreditCardStatement | None, counts_on: date
) -> date:
    """The cut-off of the cycle that includes `counts_on`."""
    if last is not None and counts_on <= last.cycle_ends_on:
        return min(e for e in await _statement_ends(session, card.id) if e >= counts_on)
    starts_on = await _open_cycle_start(session, card, last)
    ends_on = await _cycle_end(session, card, last, starts_on)
    if counts_on <= ends_on:
        return ends_on
    return next_cutoff_on_or_after(card.statement_cutoff_day, counts_on)


async def _plans(session: AsyncSession, card: CreditCard) -> list[tuple[UUID, Plan]]:
    """Every purchase of the card, with the day a payment settled it."""
    # Deleting a payment empties `settled_by_payment_id` in the database only.
    rows = await session.execute(
        select(CreditCardPurchase, CreditCardPayment)
        .outerjoin(
            CreditCardPayment, CreditCardPayment.id == CreditCardPurchase.settled_by_payment_id
        )
        .where(CreditCardPurchase.card_id == card.id)
        .execution_options(populate_existing=True)
    )
    return [
        (
            purchase.id,
            Plan(
                kind=purchase.kind,
                amount_minor=purchase.amount_minor,
                installments_total=purchase.installments_total,
                purchased_on=purchase.purchased_on,
                counts_on=purchase.counted_on,
                monthly_rate_pct=purchase.monthly_rate_pct,
                interest_from_purchase=card.interest_from_purchase,
                installment_amount_minor=purchase.installment_amount_minor,
                first_installment_on=purchase.first_installment_on,
                settled_on=payment.counted_on if payment else None,
            ),
        )
        for purchase, payment in rows
    ]


async def _statement_ends(session: AsyncSession, card_id: UUID) -> list[date]:
    return list(
        await session.scalars(
            select(CreditCardStatement.cycle_ends_on).where(
                CreditCardStatement.card_id == card_id
            )
        )
    )


@dataclass(frozen=True)
class CycleCharges:
    purchases_minor: int
    installments_minor: int
    interest_minor: int
    fees_minor: int

    @property
    def total_minor(self) -> int:
        return (
            self.purchases_minor + self.installments_minor + self.interest_minor
            + self.fees_minor
        )


def _cycle_charges(
    card: CreditCard, plans: list[Plan], cycle: Cycle, ends: list[date], through: date
) -> CycleCharges:
    """Everything new in a cycle up to `through`. A statement and the open
    cycle both read it, so they can never disagree."""
    purchases = installments = interest = fees = 0
    for plan in plans:
        charge = cycle_charge(plan, cycle, ends, through)
        interest += charge.interest_minor
        if plan.kind == "charge":
            fees += charge.capital_minor
        elif plan.installments_total is None:
            purchases += charge.capital_minor
        else:
            installments += charge.capital_minor
    if through >= cycle.ends_on and card.status == "active":
        fees += card.management_fee_minor or 0
    return CycleCharges(purchases, installments, interest, fees)


@dataclass(frozen=True)
class CarriedBalance:
    """What the latest statement leaves to pay: the bank's figures when they
    were confirmed, the calculated ones otherwise."""

    balance_minor: int = 0
    minimum_minor: int = 0
    credit_minor: int = 0
    interest_minor: int = 0
    due_on: date = date.min


def _carried(
    card: CreditCard, last: CreditCardStatement | None, plans: list[Plan], ends: list[date]
) -> CarriedBalance:
    if last is None:
        return CarriedBalance()
    if (
        last.confirmed_minimum_minor is None
        or last.confirmed_total_minor is None
        or last.confirmed_due_on is None
    ):
        return CarriedBalance(
            last.closing_balance_minor, last.minimum_payment_minor,
            last.credit_balance_minor, last.interest_charged_minor, last.payment_due_on,
        )
    if card.minimum_method == "installments":
        balance = last.confirmed_minimum_minor
    else:
        # The bank's total also asks for the installments still to come.
        still_to_come = sum(
            unbilled_capital(p, ends) for p in plans if p.counts_on <= last.cycle_ends_on
        )
        balance = max(last.confirmed_total_minor - still_to_come, 0)
    return CarriedBalance(
        balance, last.confirmed_minimum_minor, 0 if balance else last.credit_balance_minor,
        last.interest_charged_minor, last.confirmed_due_on,
    )


async def _payments(
    session: AsyncSession,
    card_id: UUID,
    starts_on: date,
    ends_on: date,
    paid_by: date | None = None,
) -> int:
    """Payments counting between two dates; with `paid_by`, only those really
    made on or before that day, whenever they were recorded."""
    query = select(func.coalesce(func.sum(CreditCardPayment.amount_minor), 0)).where(
        CreditCardPayment.card_id == card_id,
        _PAYMENT_COUNTS_ON.between(starts_on, ends_on),
    )
    if paid_by is not None:
        query = query.where(CreditCardPayment.paid_on <= paid_by)
    return int(await session.scalar(query) or 0)


async def _cycle_end(
    session: AsyncSession, card: CreditCard, last: CreditCardStatement | None, starts_on: date
) -> date:
    """The cut-off that closes the cycle starting on `starts_on`.

    After moving the cut-off day, the first one can be only days away; that
    cycle runs to the next month instead. The opening statement migration 0028
    wrote, a card's first and generated by its last day, ends mid-cycle: the
    one after it keeps its nearest cut-off."""
    ends_on = next_cutoff_on_or_after(card.statement_cutoff_day, starts_on)
    if last is None or (ends_on - starts_on).days >= SHORTEST_CYCLE_DAYS:
        return ends_on
    timezone = ZoneInfo(await _timezone(session, card.household_id))
    if last.generated_at.astimezone(timezone).date() <= last.cycle_ends_on:
        first_end = min(await _statement_ends(session, card.id))
        if last.cycle_ends_on == first_end:
            return ends_on
    return next_cutoff_on_or_after(card.statement_cutoff_day, ends_on + timedelta(days=1))


async def ensure_statements_current(
    session: AsyncSession, card: CreditCard, today: date
) -> list[CreditCardStatement]:
    """Generates every statement whose cut-off has already passed and that
    does not exist yet, oldest first, each depending on the previous one's
    closing balance (FR-M2-26, FR-M2-27, FR-M2-28).

    Owns its transaction boundary: read routes never commit, and a statement
    that is only flushed is rebuilt from scratch on every request. The row
    lock on the card serializes concurrent readers, so the second one sees
    what the first committed instead of colliding on uq_ccs_card_cycle."""
    generated: list[CreditCardStatement] = []
    await _lock_card(session, card.id)
    last = await latest_statement(session, card.id)
    plans = [plan for _, plan in await _plans(session, card)]
    ends = await _statement_ends(session, card.id)

    while True:
        starts_on = await _open_cycle_start(session, card, last)
        cycle = Cycle(starts_on, await _cycle_end(session, card, last, starts_on))
        if cycle.ends_on >= today:
            break

        carried = _carried(card, last, plans, ends)
        charges = _cycle_charges(card, plans, cycle, ends, cycle.ends_on)
        payments_total = await _payments(session, card.id, cycle.starts_on, cycle.ends_on)
        paid_on_time = await _payments(
            session, card.id, cycle.starts_on, cycle.ends_on, carried.due_on
        )
        figures = compute_statement(
            opening_balance_minor=carried.balance_minor,
            purchases_total_minor=charges.purchases_minor,
            installments_due_minor=charges.installments_minor,
            payments_total_minor=payments_total,
            interest_rate_monthly_pct=Decimal(str(card.interest_rate_monthly_pct)),
            minimum_payment_pct=Decimal(str(card.minimum_payment_pct)),
            minimum_payment_floor_minor=card.minimum_payment_floor_minor,
            previous_interest_minor=carried.interest_minor,
            paid_on_time_minor=paid_on_time,
            plan_interest_minor=charges.interest_minor,
            fees_total_minor=charges.fees_minor,
            previous_credit_minor=carried.credit_minor,
            minimum_method=card.minimum_method,
        )
        last = CreditCardStatement(
            id=new_id(), household_id=card.household_id, card_id=card.id,
            cycle_starts_on=cycle.starts_on, cycle_ends_on=cycle.ends_on,
            opening_balance_minor=carried.balance_minor,
            purchases_total_minor=charges.purchases_minor,
            installments_due_minor=charges.installments_minor,
            interest_charged_minor=figures.interest_charged_minor,
            fees_total_minor=charges.fees_minor,
            payments_total_minor=payments_total,
            closing_balance_minor=figures.closing_balance_minor,
            minimum_payment_minor=figures.minimum_payment_minor,
            credit_balance_minor=figures.credit_balance_minor,
            payment_due_on=cycle.ends_on + timedelta(days=card.payment_due_days),
        )
        session.add(last)
        await session.flush()
        generated.append(last)
        ends.append(cycle.ends_on)

    if generated:
        await session.commit()
    return generated


@dataclass(frozen=True)
class PurchaseProgress:
    remaining_minor: int
    installments_billed: int


@dataclass(frozen=True)
class CardFigures:
    balance: BalanceFigures
    latest_statement: CreditCardStatement | None
    payment_due_on: date | None
    next_cutoff_on: date
    next_statement_minor: int
    purchases: dict[UUID, PurchaseProgress]


async def card_figures(session: AsyncSession, card: CreditCard, today: date) -> CardFigures:
    """Every derived figure of a card, for every endpoint that shows one.

    The open cycle is counted exactly as `ensure_statements_current` will
    close it. What is not due yet is deferred, so no peso is counted twice."""
    await ensure_statements_current(session, card, today)
    last = await latest_statement(session, card.id)
    ends = await _statement_ends(session, card.id)
    by_purchase = await _plans(session, card)
    plans = [plan for _, plan in by_purchase]
    starts_on = await _open_cycle_start(session, card, last)
    cycle = Cycle(starts_on, await _cycle_end(session, card, last, starts_on))
    carried = _carried(card, last, plans, ends)

    balance = compute_balance(
        credit_limit_minor=card.credit_limit_minor,
        statement_balance_minor=carried.balance_minor,
        minimum_payment_minor=carried.minimum_minor,
        paid_minor=carried.credit_minor
        + await _payments(session, card.id, cycle.starts_on, today),
        open_charges_minor=_cycle_charges(card, plans, cycle, ends, today).total_minor,
        deferred_minor=sum(deferred(p, cycle, ends, today) for p in plans),
    )
    next_statement = await _next_statement(session, card, carried, plans, cycle, ends, today)
    return CardFigures(
        balance=balance,
        latest_statement=last,
        payment_due_on=carried.due_on if last else None,
        next_cutoff_on=cycle.ends_on,
        next_statement_minor=next_statement,
        purchases={
            purchase_id: PurchaseProgress(
                remaining_minor=0 if plan.settled_on else unbilled_capital(plan, ends),
                installments_billed=installments_billed(plan, ends),
            )
            for purchase_id, plan in by_purchase
        },
    )


async def _next_statement(
    session: AsyncSession, card: CreditCard, carried: CarriedBalance, plans: list[Plan],
    cycle: Cycle, ends: list[date], today: date,
) -> int:
    """What the open cycle will add by its cut-off if nothing else is bought.

    What is left of the latest statement is not in here: it is owed already.
    Its interest is, once the limit date has passed and it is certain."""
    charges = _cycle_charges(card, plans, cycle, ends, cycle.ends_on).total_minor
    if today > carried.due_on:
        on_time = await _payments(
            session, card.id, cycle.starts_on, cycle.ends_on, carried.due_on
        )
        charges += round_pct(
            unpaid_on_time(carried.balance_minor, carried.interest_minor, on_time),
            Decimal(str(card.interest_rate_monthly_pct)),
        )
    paid = carried.credit_minor + await _payments(
        session, card.id, cycle.starts_on, cycle.ends_on
    )
    return max(charges - max(paid - carried.balance_minor, 0), 0)


async def outstanding_minor(session: AsyncSession, card: CreditCard, today: date) -> int:
    """What is left to pay of the latest statement (FR-M2-30)."""
    return (await card_figures(session, card, today)).balance.outstanding_minor


async def current_cycle_balance(session: AsyncSession, card: CreditCard, today: date) -> int:
    """What the not-yet-closed cycle adds. Never used in any visibility
    summary or debt total (FR-M2-30) — display only."""
    return (await card_figures(session, card, today)).balance.current_cycle_balance_minor


async def total_outstanding(session: AsyncSession, member_id: UUID) -> int:
    total = 0
    for card in await list_cards(session, member_id):
        total += await outstanding_minor(
            session, card, await _today(session, card.household_id)
        )
    return total


async def payments_in_period(
    session: AsyncSession, member_id: UUID, start: date, end: date
) -> int:
    total = await session.scalar(
        select(func.coalesce(func.sum(CreditCardPayment.amount_minor), 0))
        .select_from(CreditCardPayment)
        .join(CreditCard, CreditCard.id == CreditCardPayment.card_id)
        .where(
            CreditCard.member_id == member_id,
            CreditCardPayment.paid_on >= start,
            CreditCardPayment.paid_on <= end,
        )
    )
    return int(total or 0)


async def _assert_expense_category(
    session: AsyncSession, member: HouseholdMember, category_id: UUID
) -> None:
    """Same rule as a transaction's categories (INV-D-04): the household's
    own, and of the matching kind. A purchase is spending."""
    category = await session.scalar(
        select(Category).where(
            Category.id == category_id, Category.household_id == member.household_id
        )
    )
    if category is None:
        raise NotFoundError
    if category.kind != "expense":
        raise CategoryKindMismatchError


async def add_purchase(
    session: AsyncSession,
    member: HouseholdMember,
    card_id: UUID,
    description: str,
    category_id: UUID | None,
    amount_minor: int,
    purchased_on: date,
    installments_total: int | None,
    installment_amount_minor: int | None,
    first_installment_on: date | None,
    *,
    kind: str = "purchase",
    billed_next: bool = False,
) -> CreditCardPurchase:
    """With only `installments_total`, the server works out the plan and copies
    the card's rate. The three fields together are stored as sent, without a
    rate: that is what clients from before the rates send."""
    card = await _get_owned_card(session, member, card_id)
    if category_id is not None:
        await _assert_expense_category(session, member, category_id)
    counts_on = await _counts_on(session, card, purchased_on, billed_next)
    rate = None
    if installment_amount_minor is None:
        rate = _rate_for(card, kind)
        if installments_total == 1:
            installments_total = None
        if installments_total is not None:
            installment_amount_minor = amount_minor // installments_total
            first_installment_on = await _cutoff_counting(
                session, card, await latest_statement(session, card.id), counts_on
            )
    purchase = CreditCardPurchase(
        id=new_id(), household_id=card.household_id, card_id=card.id,
        description=description, category_id=category_id, amount_minor=amount_minor,
        purchased_on=purchased_on, installments_total=installments_total,
        installment_amount_minor=installment_amount_minor,
        first_installment_on=first_installment_on, counts_on=counts_on, kind=kind,
        monthly_rate_pct=rate,
    )
    session.add(purchase)
    await session.flush()
    return purchase


def _rate_for(card: CreditCard, kind: str) -> Decimal:
    if kind == "advance" and card.advance_rate_monthly_pct is not None:
        return card.advance_rate_monthly_pct
    return Decimal(str(card.interest_rate_monthly_pct))


@dataclass(frozen=True)
class Quote:
    monthly_rate_pct: Decimal
    installments: list[tuple[date, Installment]]


async def quote_purchase(
    session: AsyncSession, member: HouseholdMember, card_id: UUID, amount_minor: int,
    kind: str, purchased_on: date, installments_total: int, *, billed_next: bool = False,
) -> Quote:
    """What a purchase would bill, cut-off by cut-off. Writes nothing."""
    card = await _get_owned_card(session, member, card_id)
    last = await latest_statement(session, card.id)
    counts_on = await _counting_day(session, card, last, purchased_on, billed_next)
    rate = _rate_for(card, kind)
    plan = Plan(
        kind=kind, amount_minor=amount_minor,
        installments_total=installments_total if installments_total > 1 else None,
        purchased_on=purchased_on, counts_on=counts_on, monthly_rate_pct=rate,
        interest_from_purchase=card.interest_from_purchase,
    )
    cutoff_on = await _cutoff_counting(session, card, last, counts_on)
    lines = []
    for number in range(1, installments_total + 1):
        lines.append((cutoff_on, installment(plan, number, cutoff_on)))
        cutoff_on = next_cutoff_on_or_after(
            card.statement_cutoff_day, cutoff_on + timedelta(days=1)
        )
    return Quote(monthly_rate_pct=rate, installments=lines)


async def _is_billed(
    session: AsyncSession, card_id: UUID, entry: CreditCardPurchase | CreditCardPayment
) -> bool:
    """A statement calculated the entry (INV-D-15). One recorded afterwards for
    a cycle the bank's figures closed was never calculated: it can go."""
    statement_id = await session.scalar(
        select(CreditCardStatement.id)
        .where(
            CreditCardStatement.card_id == card_id,
            CreditCardStatement.cycle_ends_on >= entry.counted_on,
            CreditCardStatement.generated_at >= entry.created_at,
        )
        .limit(1)
    )
    return statement_id is not None


async def delete_purchase(
    session: AsyncSession, member: HouseholdMember, card_id: UUID, purchase_id: UUID
) -> None:
    card = await _get_owned_card(session, member, card_id)
    purchase = await session.scalar(
        select(CreditCardPurchase).where(
            CreditCardPurchase.id == purchase_id, CreditCardPurchase.card_id == card.id
        )
    )
    if purchase is None:
        raise NotFoundError
    if await _is_billed(session, card.id, purchase):
        raise PurchaseAlreadyBilledError
    await session.delete(purchase)
    await session.flush()


async def add_payment(
    session: AsyncSession,
    member: HouseholdMember,
    card_id: UUID,
    amount_minor: int,
    paid_on: date,
    note: str | None,
    *,
    settles_all: bool = False,
    billed_next: bool = False,
) -> CreditCardPayment:
    card = await _get_owned_card(session, member, card_id)
    to_settle: list[UUID] = []
    if settles_all:
        today = await _today(session, card.household_id)
        await ensure_statements_current(session, card, today)
        await _lock_card(session, card.id)
        figures = await card_figures(session, card, today)
        if amount_minor < figures.balance.total_debt_minor:
            raise PayoffAmountTooLowError
        # A purchase dated ahead is not in the debt until its day, unless it
        # is in installments: those take up the limit from the first day.
        to_settle = [
            purchase_id
            for purchase_id, plan in await _plans(session, card)
            if figures.purchases[purchase_id].remaining_minor
            and (plan.installments_total is not None or plan.counts_on <= today)
        ]
    payment = CreditCardPayment(
        id=new_id(), household_id=card.household_id, card_id=card.id,
        amount_minor=amount_minor, paid_on=paid_on, note=note,
        # Settling everything pays the open cycle too, whatever its date.
        counts_on=await _counts_on(session, card, paid_on, billed_next or settles_all),
    )
    session.add(payment)
    await session.flush()
    if to_settle:
        await session.execute(
            update(CreditCardPurchase)
            .where(CreditCardPurchase.id.in_(to_settle))
            .values(settled_by_payment_id=payment.id)
        )
    return payment


async def confirm_bank_figures(
    session: AsyncSession, member: HouseholdMember, card_id: UUID, statement_id: UUID,
    minimum_minor: int, total_minor: int, due_on: date, *, billed_next: list[UUID] | None = None,
) -> CreditCard:
    """The bank's own figures for the latest statement, beside the calculated
    ones, which stay as they are (INV-D-14).

    The first time, late entries stop counting in the open cycle: the figures
    already include them, except the ones in `billed_next`."""
    card = await _get_owned_card(session, member, card_id)
    await ensure_statements_current(session, card, await _today(session, card.household_id))
    await _lock_card(session, card.id)
    statement = await session.scalar(
        select(CreditCardStatement).where(
            CreditCardStatement.id == statement_id, CreditCardStatement.card_id == card.id
        )
    )
    if statement is None:
        raise NotFoundError
    last = await latest_statement(session, card.id)
    if last is None or last.id != statement.id:
        raise StatementNotLatestError
    if statement.confirmed_at is None:
        await _return_late_entries(session, card.id, statement.cycle_ends_on, billed_next or [])
    statement.confirmed_minimum_minor = minimum_minor
    statement.confirmed_total_minor = total_minor
    statement.confirmed_due_on = due_on
    statement.confirmed_at = datetime.now(UTC)
    await session.flush()
    return card


async def _return_late_entries(
    session: AsyncSession, card_id: UUID, cutoff: date, billed_next: list[UUID]
) -> None:
    """Entries dated by the cut-off that count after it go back to their date."""
    settling = select(CreditCardPurchase.settled_by_payment_id).where(
        CreditCardPurchase.card_id == card_id,
        CreditCardPurchase.settled_by_payment_id.is_not(None),
    )
    await session.execute(
        update(CreditCardPurchase)
        .where(
            CreditCardPurchase.card_id == card_id,
            CreditCardPurchase.purchased_on <= cutoff,
            CreditCardPurchase.counts_on > cutoff,
            CreditCardPurchase.id.not_in(billed_next),
        )
        .values(counts_on=CreditCardPurchase.purchased_on)
    )
    await session.execute(
        update(CreditCardPayment)
        .where(
            CreditCardPayment.card_id == card_id,
            CreditCardPayment.paid_on <= cutoff,
            CreditCardPayment.counts_on > cutoff,
            CreditCardPayment.id.not_in(billed_next),
            CreditCardPayment.id.not_in(settling),
        )
        .values(counts_on=CreditCardPayment.paid_on)
    )


async def delete_payment(
    session: AsyncSession, member: HouseholdMember, card_id: UUID, payment_id: UUID
) -> None:
    card = await _get_owned_card(session, member, card_id)
    payment = await session.scalar(
        select(CreditCardPayment).where(
            CreditCardPayment.id == payment_id, CreditCardPayment.card_id == card.id
        )
    )
    if payment is None:
        raise NotFoundError
    if await _is_billed(session, card.id, payment):
        raise PaymentAlreadyBilledError
    await session.delete(payment)
    await session.flush()


async def delete_card(session: AsyncSession, member: HouseholdMember, card_id: UUID) -> None:
    card = await _get_owned_card(session, member, card_id)
    has_purchases = await session.scalar(
        select(func.count()).select_from(CreditCardPurchase).where(
            CreditCardPurchase.card_id == card.id
        )
    )
    has_payments = await session.scalar(
        select(func.count()).select_from(CreditCardPayment).where(
            CreditCardPayment.card_id == card.id
        )
    )
    if has_purchases or has_payments:
        raise CreditCardHasActivityError
    await session.delete(card)
    await session.flush()


async def statement_breakdowns(
    session: AsyncSession, card: CreditCard, statements: list[CreditCardStatement]
) -> dict[UUID, StatementBreakdown]:
    """What each statement went into, for the ones their entries explain."""
    plans = dict(await _plans(session, card))
    rows = await session.execute(
        select(
            CreditCardPurchase.id, CreditCardPurchase.category_id, CreditCardPurchase.created_at
        ).where(CreditCardPurchase.card_id == card.id)
    )
    entries = [Entry(plans[purchase_id], category_id, at) for purchase_id, category_id, at in rows]
    named = await session.execute(
        select(Category.id, Category.name).where(
            Category.household_id == card.household_id,
            Category.id.in_({e.category_id for e in entries if e.category_id}),
        )
    )
    names = {category_id: name for category_id, name in named}
    ends = await _statement_ends(session, card.id)
    found = {s.id: break_down(s, entries, ends, names) for s in statements}
    return {statement_id: each for statement_id, each in found.items() if each}


CardDetail = tuple[
    CreditCard, list[CreditCardPurchase], list[CreditCardPayment], list[CreditCardStatement]
]


async def get_card_detail(
    session: AsyncSession, member: HouseholdMember, card_id: UUID
) -> CardDetail:
    card = await _get_owned_card(session, member, card_id)
    await ensure_statements_current(session, card, await _today(session, card.household_id))
    purchases = list(
        await session.scalars(
            select(CreditCardPurchase)
            .where(CreditCardPurchase.card_id == card.id)
            .order_by(CreditCardPurchase.purchased_on.desc())
        )
    )
    payments = list(
        await session.scalars(
            select(CreditCardPayment)
            .where(CreditCardPayment.card_id == card.id)
            .order_by(CreditCardPayment.paid_on.desc())
        )
    )
    statements = list(
        await session.scalars(
            select(CreditCardStatement)
            .where(CreditCardStatement.card_id == card.id)
            .order_by(CreditCardStatement.cycle_starts_on.desc())
        )
    )
    return card, purchases, payments, statements
