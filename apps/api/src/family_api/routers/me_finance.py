from datetime import date
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.cursors import MalformedCursorError
from family_api.db.models.credit_card import CreditCard
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.savings import SavingsGoal
from family_api.db.models.transaction import Transaction
from family_api.db.session import get_session
from family_api.errors import NotFoundError
from family_api.periods import parse_period, today_in
from family_api.routers.credit_card_views import (
    own_card_response,
    purchase_response,
    quote_response,
    statement_detail_response,
)
from family_api.routers.debt_views import debt_response
from family_api.schemas.credit_card import (
    BankFiguresRequest,
    CreateCreditCardPaymentRequest,
    CreateCreditCardPurchaseRequest,
    CreateCreditCardRequest,
    CreditCardDetailResponse,
    CreditCardPaymentResponse,
    CreditCardPurchaseResponse,
    CreditCardQuoteResponse,
    OwnCreditCardResponse,
    QuoteCreditCardPurchaseRequest,
    UpdateCreditCardRequest,
)
from family_api.schemas.debt import (
    CreateDebtPaymentRequest,
    CreateDebtRequest,
    DebtDetailResponse,
    DebtPaymentResponse,
    DebtResponse,
)
from family_api.schemas.finance_summary import MonthlySummaryResponse
from family_api.schemas.savings import (
    CreateEntryRequest,
    CreateGoalRequest,
    SavingsEntryResponse,
    SavingsGoalResponse,
    UpdateGoalRequest,
    UseGoalRequest,
)
from family_api.schemas.transaction import (
    CategoryRef,
    CreateTransactionRequest,
    OwnTransactionListResponse,
    OwnTransactionResponse,
    PlanPlaceFields,
    UpdateTransactionRequest,
)
from family_api.services import credit_cards as credit_card_service
from family_api.services import debts as debt_service
from family_api.services import finance_summary as finance_summary_service
from family_api.services import plan_links as plan_link_service
from family_api.services import savings as savings_service
from family_api.services import transactions as transaction_service
from family_api.services.credit_cards import CardFigures
from family_api.services.members import CurrentMember
from family_api.services.plan_links import Place
from family_api.services.transactions import (
    CategoryKindMismatchError,
    Position,
)

router = APIRouter(prefix="/me", tags=["own-finance"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]


async def _currency(session: AsyncSession, household_id: UUID) -> str:
    household = await session.get(Household, household_id)
    assert household is not None
    return household.currency


async def _timezone(session: AsyncSession, household_id: UUID) -> str:
    household = await session.get(Household, household_id)
    assert household is not None
    return household.timezone


def _named(ref_id: UUID | None, names: dict[UUID, str]) -> CategoryRef | None:
    return CategoryRef(id=ref_id, name=names[ref_id]) if ref_id in names else None


def _place(body: PlanPlaceFields) -> Place:
    return Place(body.plan_line_id, body.plan_month, body.subcategory_id)


def _transaction_response(
    transaction: Transaction, categories: list[tuple[UUID, str]], currency: str,
    names: dict[UUID, str],
) -> OwnTransactionResponse:
    return OwnTransactionResponse(
        id=transaction.id, kind=transaction.kind,
        categories=[CategoryRef(id=cid, name=cname) for cid, cname in categories],
        amount_minor=transaction.amount_minor, currency=currency,
        occurred_on=transaction.occurred_on, name=transaction.name, note=transaction.note,
        source=transaction.source, is_recurring=transaction.is_recurring,
        frequency=transaction.frequency, payment_method=transaction.payment_method,
        recurring_rule_id=transaction.recurring_rule_id,
        recurring_on=transaction.recurring_on,
        plan_line=_named(transaction.plan_line_id, names), plan_month=transaction.plan_month,
        subcategory=_named(transaction.subcategory_id, names),
    )


@router.get("/transactions")
async def list_transactions(
    member: CurrentMember,
    session: SessionDep,
    kind: Literal["income", "expense"] | None = None,
    period: str | None = None,
    category_id: UUID | None = None,
    limit: int = 50,
    cursor: str | None = None,
) -> OwnTransactionListResponse:
    try:
        after = None if cursor is None else transaction_service.decode_cursor(cursor)
    except MalformedCursorError:
        raise HTTPException(status_code=422, detail="Malformed cursor") from None
    page = min(limit, 200)
    start, end = parse_period(period, await _timezone(session, member.household_id))
    currency = await _currency(session, member.household_id)
    rows = await transaction_service.list_transactions(
        session, member.id, member.household_id, kind, start, end, category_id,
        page + 1, after,
    )
    # The extra row only tells whether there is more.
    more = len(rows) > page
    rows = rows[:page]
    names = await plan_link_service.names_for(session, [t for t, _ in rows])
    last = rows[-1][0] if more and rows else None
    return OwnTransactionListResponse(
        items=[
            _transaction_response(t, categories, currency, names)
            for t, categories in rows
        ],
        next_cursor=(
            None
            if last is None
            else transaction_service.encode_cursor(Position(last.occurred_on, last.id))
        ),
    )


@router.post("/transactions", status_code=status.HTTP_201_CREATED)
async def create_transaction(
    body: CreateTransactionRequest, member: CurrentMember, session: SessionDep
) -> OwnTransactionResponse:
    try:
        transaction = await transaction_service.create_transaction(
            session, member, body.kind, body.category_ids,
            body.amount_minor, body.occurred_on, body.name, body.note,
            body.is_recurring, body.frequency, body.payment_method, place=_place(body),
        )
    except CategoryKindMismatchError:
        raise HTTPException(
            status_code=422, detail="Category kind does not match transaction kind"
        ) from None
    await session.commit()
    rows = await transaction_service.list_transactions(
        session, member.id, member.household_id, transaction.kind,
        transaction.occurred_on, transaction.occurred_on,
    )
    categories = next(c for t, c in rows if t.id == transaction.id)
    return _transaction_response(
        transaction, categories, await _currency(session, member.household_id),
        await plan_link_service.names_for(session, [transaction]),
    )


@router.get("/transactions/{transaction_id}")
async def get_transaction(
    transaction_id: UUID, member: CurrentMember, session: SessionDep
) -> OwnTransactionResponse:
    """Own ledger only, derived rows included (they are read, never edited)."""
    transaction, categories = await transaction_service.get_own_transaction(
        session, member, transaction_id
    )
    return _transaction_response(
        transaction, categories, await _currency(session, member.household_id),
        await plan_link_service.names_for(session, [transaction]),
    )


@router.patch("/transactions/{transaction_id}")
async def update_transaction(
    transaction_id: UUID,
    body: UpdateTransactionRequest,
    member: CurrentMember,
    session: SessionDep,
) -> OwnTransactionResponse:
    try:
        transaction = await transaction_service.update_transaction(
            session, member, transaction_id, body.category_ids,
            body.amount_minor, body.occurred_on, body.name, body.note,
            body.is_recurring, body.frequency, body.payment_method,
            place_changes=body.model_dump(
                include=set(PlanPlaceFields.model_fields), exclude_unset=True, mode="python"
            ),
        )
    except CategoryKindMismatchError:
        raise HTTPException(status_code=422, detail="Category kind mismatch") from None
    await session.commit()
    transaction, categories = await transaction_service.get_own_transaction(
        session, member, transaction_id
    )
    return _transaction_response(
        transaction, categories, await _currency(session, member.household_id),
        await plan_link_service.names_for(session, [transaction]),
    )


@router.delete("/transactions/{transaction_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_transaction(
    transaction_id: UUID, member: CurrentMember, session: SessionDep
) -> None:
    await transaction_service.delete_transaction(session, member, transaction_id)
    await session.commit()


@router.get("/monthly-summary")
async def monthly_summary(
    member: CurrentMember, session: SessionDep, period: str | None = None
) -> MonthlySummaryResponse:
    start, end = parse_period(period, await _timezone(session, member.household_id))
    currency = await _currency(session, member.household_id)
    figures = await finance_summary_service.monthly_summary(session, member.id, start, end)
    return MonthlySummaryResponse(
        period=f"{start.year:04d}-{start.month:02d}",
        currency=currency,
        income_minor=figures.income_minor,
        expenses_minor=figures.expenses_minor,
        saved_minor=figures.saved_minor,
        debt_payments_minor=figures.debt_payments_minor,
        remaining_minor=figures.remaining_minor,
        status=figures.status,
    )


def _goal_response(goal: SavingsGoal, balance: int, currency: str) -> SavingsGoalResponse:
    state, days_remaining, is_overdue = savings_service.goal_state(
        balance, goal.target_amount_minor, goal.target_date, date.today(), goal.used_on
    )
    return SavingsGoalResponse(
        id=goal.id, name=goal.name, target_amount_minor=goal.target_amount_minor,
        target_date=goal.target_date, priority=goal.priority, balance_minor=balance,
        progress=savings_service.progress(balance, goal.target_amount_minor),
        currency=currency, days_remaining=days_remaining, is_overdue=is_overdue, state=state,
        used_on=goal.used_on,
    )


async def _goal_by_id(
    session: AsyncSession, member: HouseholdMember, goal_id: UUID
) -> SavingsGoalResponse:
    rows = await savings_service.list_goals_with_balances(session, member.id)
    found = next(((g, b) for g, b in rows if g.id == goal_id), None)
    if found is None:
        raise NotFoundError
    goal, balance = found
    return _goal_response(goal, balance, await _currency(session, member.household_id))


@router.get("/savings-goals")
async def list_goals(member: CurrentMember, session: SessionDep) -> list[SavingsGoalResponse]:
    currency = await _currency(session, member.household_id)
    rows = await savings_service.list_goals_with_balances(session, member.id)
    return [_goal_response(g, balance, currency) for g, balance in rows]


@router.post("/savings-goals", status_code=status.HTTP_201_CREATED)
async def create_goal(
    body: CreateGoalRequest, member: CurrentMember, session: SessionDep
) -> SavingsGoalResponse:
    goal = await savings_service.create_goal(
        session, member, body.name, body.target_amount_minor, body.target_date, body.priority
    )
    await session.commit()
    return _goal_response(goal, 0, await _currency(session, member.household_id))


@router.get("/savings-goals/{goal_id}")
async def get_goal(
    goal_id: UUID, member: CurrentMember, session: SessionDep
) -> SavingsGoalResponse:
    return await _goal_by_id(session, member, goal_id)


@router.patch("/savings-goals/{goal_id}")
async def update_goal(
    goal_id: UUID, body: UpdateGoalRequest, member: CurrentMember, session: SessionDep
) -> SavingsGoalResponse:
    await savings_service.update_goal(
        session, member, goal_id, body.model_dump(exclude_unset=True)
    )
    await session.commit()
    return await _goal_by_id(session, member, goal_id)


@router.delete("/savings-goals/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_goal(goal_id: UUID, member: CurrentMember, session: SessionDep) -> None:
    await savings_service.delete_goal(session, member, goal_id)
    await session.commit()


@router.get("/savings-goals/{goal_id}/entries")
async def list_entries(
    goal_id: UUID, member: CurrentMember, session: SessionDep
) -> list[SavingsEntryResponse]:
    entries = await savings_service.list_entries(session, member, goal_id)
    currency = await _currency(session, member.household_id)
    return [
        SavingsEntryResponse(
            id=e.id, kind=e.kind, amount_minor=e.amount_minor,
            occurred_on=e.occurred_on, note=e.note, currency=currency,
        )
        for e in entries
    ]


@router.post("/savings-goals/{goal_id}/entries", status_code=status.HTTP_201_CREATED)
async def add_entry(
    goal_id: UUID, body: CreateEntryRequest, member: CurrentMember, session: SessionDep
) -> SavingsGoalResponse:
    await savings_service.add_entry(
        session, member, goal_id, body.kind, body.amount_minor, body.occurred_on, body.note
    )
    await session.commit()
    return await _goal_by_id(session, member, goal_id)


@router.delete(
    "/savings-goals/{goal_id}/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def delete_entry(
    goal_id: UUID, entry_id: UUID, member: CurrentMember, session: SessionDep
) -> None:
    await savings_service.delete_entry(session, member, goal_id, entry_id)
    await session.commit()


@router.post("/savings-goals/{goal_id}/use")
async def use_goal(
    goal_id: UUID, body: UseGoalRequest, member: CurrentMember, session: SessionDep
) -> SavingsGoalResponse:
    used_on = body.used_on or today_in(await _timezone(session, member.household_id))
    await savings_service.mark_goal_used(session, member, goal_id, used_on)
    await session.commit()
    return await _goal_by_id(session, member, goal_id)


@router.delete("/savings-goals/{goal_id}/use")
async def unuse_goal(
    goal_id: UUID, member: CurrentMember, session: SessionDep
) -> SavingsGoalResponse:
    await savings_service.unmark_goal_used(session, member, goal_id)
    await session.commit()
    return await _goal_by_id(session, member, goal_id)


@router.get("/debts")
async def list_debts(member: CurrentMember, session: SessionDep) -> list[DebtResponse]:
    currency = await _currency(session, member.household_id)
    rows = await debt_service.list_debts_with_figures(session, member.id)
    return [debt_response(d, figures, currency) for d, figures in rows]


@router.post("/debts", status_code=status.HTTP_201_CREATED)
async def create_debt(
    body: CreateDebtRequest, member: CurrentMember, session: SessionDep
) -> DebtResponse:
    debt = await debt_service.create_debt(
        session, member, body.name, body.creditor_type, body.creditor_label,
        body.principal_minor, body.annual_interest_rate, body.due_day,
        body.installments_total, body.installment_amount_minor,
        body.first_installment_on, body.minimum_payment_minor,
    )
    await session.commit()
    currency = await _currency(session, member.household_id)
    rows = await debt_service.list_debts_with_figures(session, member.id)
    d, figures = next(row for row in rows if row[0].id == debt.id)
    return debt_response(d, figures, currency)


@router.get("/debts/{debt_id}")
async def get_debt(
    debt_id: UUID, member: CurrentMember, session: SessionDep
) -> DebtDetailResponse:
    debt, outstanding, payments = await debt_service.get_debt_detail(session, member, debt_id)
    figures = debt_service.debt_figures(
        debt, outstanding, max((p.paid_on for p in payments), default=None), date.today()
    )
    currency = await _currency(session, member.household_id)
    base = debt_response(debt, figures, currency)
    return DebtDetailResponse(
        **base.model_dump(),
        payments=[
            DebtPaymentResponse(
                id=p.id, amount_minor=p.amount_minor, paid_on=p.paid_on, note=p.note,
                payment_method=p.payment_method,
            )
            for p in payments
        ],
    )


@router.delete("/debts/{debt_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_debt(debt_id: UUID, member: CurrentMember, session: SessionDep) -> None:
    await debt_service.delete_debt(session, member, debt_id)
    await session.commit()


@router.post("/debts/{debt_id}/payments", status_code=status.HTTP_201_CREATED)
async def add_debt_payment(
    debt_id: UUID,
    body: CreateDebtPaymentRequest,
    member: CurrentMember,
    session: SessionDep,
) -> DebtResponse:
    _, payment = await debt_service.add_payment(
        session, member, debt_id, body.amount_minor, body.paid_on, body.note,
        body.payment_method,
    )
    await session.commit()
    currency = await _currency(session, member.household_id)
    rows = await debt_service.list_debts_with_figures(session, member.id)
    d, figures = next(row for row in rows if row[0].id == debt_id)
    response = debt_response(d, figures, currency)
    response.last_payment_id = payment.id
    return response


@router.delete(
    "/debts/{debt_id}/payments/{payment_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def delete_debt_payment(
    debt_id: UUID, payment_id: UUID, member: CurrentMember, session: SessionDep
) -> None:
    await debt_service.delete_payment(session, member, debt_id, payment_id)
    await session.commit()


def _rate(value: float | None) -> Decimal | None:
    return Decimal(str(value)) if value is not None else None


async def _card_figures(
    session: AsyncSession, member: HouseholdMember, card: CreditCard
) -> CardFigures:
    today = today_in(await _timezone(session, member.household_id))
    return await credit_card_service.card_figures(session, card, today)


async def _card_response(
    session: AsyncSession, member: HouseholdMember, card: CreditCard
) -> OwnCreditCardResponse:
    figures = await _card_figures(session, member, card)
    return own_card_response(card, figures, await _currency(session, member.household_id))


@router.get("/credit-cards")
async def list_credit_cards(
    member: CurrentMember, session: SessionDep
) -> list[OwnCreditCardResponse]:
    cards = await credit_card_service.list_cards(session, member.id)
    return [await _card_response(session, member, c) for c in cards]


@router.post("/credit-cards", status_code=status.HTTP_201_CREATED)
async def create_credit_card(
    body: CreateCreditCardRequest, member: CurrentMember, session: SessionDep
) -> OwnCreditCardResponse:
    card = await credit_card_service.create_card(
        session, member, body.nickname, body.bank_label, body.credit_limit_minor,
        Decimal(str(body.interest_rate_monthly_pct)), Decimal(str(body.minimum_payment_pct)),
        body.minimum_payment_floor_minor, body.statement_cutoff_day, body.payment_due_days,
        minimum_method=body.minimum_method, interest_from_purchase=body.interest_from_purchase,
        advance_rate_monthly_pct=_rate(body.advance_rate_monthly_pct),
        management_fee_minor=body.management_fee_minor,
        network=body.network, last_four=body.last_four, expires=body.expires,
    )
    await session.commit()
    return await _card_response(session, member, card)


@router.post("/credit-cards/quote")
async def quote_credit_card_purchase(
    body: QuoteCreditCardPurchaseRequest, member: CurrentMember, session: SessionDep
) -> CreditCardQuoteResponse:
    quote = await credit_card_service.quote_purchase(
        session, member, body.card_id, body.amount_minor, body.kind, body.purchased_on,
        body.installments_total, billed_next=body.billed_next,
    )
    return quote_response(quote, await _currency(session, member.household_id))


@router.patch("/credit-cards/{card_id}")
async def update_credit_card(
    card_id: UUID, body: UpdateCreditCardRequest, member: CurrentMember, session: SessionDep
) -> OwnCreditCardResponse:
    changes = body.model_dump(exclude_unset=True)
    for name in ("interest_rate_monthly_pct", "minimum_payment_pct", "advance_rate_monthly_pct"):
        if name in changes:
            changes[name] = _rate(changes[name])
    card = await credit_card_service.update_card(session, member, card_id, changes)
    await session.commit()
    return await _card_response(session, member, card)


@router.put("/credit-cards/{card_id}/statements/{statement_id}/bank-figures")
async def confirm_credit_card_bank_figures(
    card_id: UUID, statement_id: UUID, body: BankFiguresRequest, member: CurrentMember,
    session: SessionDep,
) -> OwnCreditCardResponse:
    card = await credit_card_service.confirm_bank_figures(
        session, member, card_id, statement_id, body.minimum_payment_minor,
        body.total_payment_minor, body.payment_due_on, billed_next=body.billed_next,
    )
    await session.commit()
    return await _card_response(session, member, card)


@router.get("/credit-cards/{card_id}")
async def get_credit_card(
    card_id: UUID, member: CurrentMember, session: SessionDep
) -> CreditCardDetailResponse:
    card, purchases, payments, statements = await credit_card_service.get_card_detail(
        session, member, card_id
    )
    figures = await _card_figures(session, member, card)
    breakdowns = await credit_card_service.statement_breakdowns(session, card, statements)
    base = own_card_response(card, figures, await _currency(session, member.household_id))
    return CreditCardDetailResponse(
        **base.model_dump(),
        purchases=[purchase_response(p, figures.purchases[p.id]) for p in purchases],
        payments=[
            CreditCardPaymentResponse(
                id=p.id, amount_minor=p.amount_minor, paid_on=p.paid_on, note=p.note,
                counts_on=p.counted_on,
            )
            for p in payments
        ],
        statements=[statement_detail_response(s, breakdowns.get(s.id)) for s in statements],
    )


@router.delete("/credit-cards/{card_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_credit_card(card_id: UUID, member: CurrentMember, session: SessionDep) -> None:
    await credit_card_service.delete_card(session, member, card_id)
    await session.commit()


@router.post("/credit-cards/{card_id}/purchases", status_code=status.HTTP_201_CREATED)
async def add_credit_card_purchase(
    card_id: UUID, body: CreateCreditCardPurchaseRequest, member: CurrentMember, session: SessionDep
) -> CreditCardPurchaseResponse:
    try:
        purchase = await credit_card_service.add_purchase(
            session, member, card_id, body.description, body.category_id, body.amount_minor,
            body.purchased_on, body.installments_total, body.installment_amount_minor,
            body.first_installment_on, kind=body.kind, billed_next=body.billed_next,
        )
        # Apart from the card's own rules, and in the same transaction.
        await plan_link_service.place_purchase(session, member, purchase, _place(body))
    except CategoryKindMismatchError:
        raise HTTPException(
            status_code=422, detail="A card purchase needs an expense category"
        ) from None
    await session.commit()
    card, *_ = await credit_card_service.get_card_detail(session, member, card_id)
    figures = await _card_figures(session, member, card)
    return purchase_response(purchase, figures.purchases[purchase.id])


@router.delete(
    "/credit-cards/{card_id}/purchases/{purchase_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def delete_credit_card_purchase(
    card_id: UUID, purchase_id: UUID, member: CurrentMember, session: SessionDep
) -> None:
    await credit_card_service.delete_purchase(session, member, card_id, purchase_id)
    await session.commit()


@router.post("/credit-cards/{card_id}/payments", status_code=status.HTTP_201_CREATED)
async def add_credit_card_payment(
    card_id: UUID, body: CreateCreditCardPaymentRequest, member: CurrentMember, session: SessionDep
) -> OwnCreditCardResponse:
    await credit_card_service.add_payment(
        session, member, card_id, body.amount_minor, body.paid_on, body.note,
        settles_all=body.settles_all, billed_next=body.billed_next,
    )
    await session.commit()
    card, *_ = await credit_card_service.get_card_detail(session, member, card_id)
    return await _card_response(session, member, card)


@router.delete(
    "/credit-cards/{card_id}/payments/{payment_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def delete_credit_card_payment(
    card_id: UUID, payment_id: UUID, member: CurrentMember, session: SessionDep
) -> None:
    await credit_card_service.delete_payment(session, member, card_id, payment_id)
    await session.commit()
