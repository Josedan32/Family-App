"""One way to turn a card and its derived figures into a response.

Both the member's own cards and another member's (at FULL visibility) read
through here, mirroring routers/debt_views.py.
"""

from family_api.db.models.credit_card import (
    CreditCard,
    CreditCardPurchase,
    CreditCardStatement,
)
from family_api.schemas.credit_card import (
    CreditCardPurchaseResponse,
    CreditCardQuoteResponse,
    CreditCardResponse,
    CreditCardStatementDetailResponse,
    CreditCardStatementResponse,
    OwnCreditCardResponse,
    QuotedInstallmentResponse,
    StatementBreakdownResponse,
)
from family_api.services.credit_card_breakdowns import StatementBreakdown
from family_api.services.credit_cards import CardFigures, PurchaseProgress, Quote


def purchase_response(
    purchase: CreditCardPurchase, progress: PurchaseProgress
) -> CreditCardPurchaseResponse:
    rate = purchase.monthly_rate_pct
    return CreditCardPurchaseResponse(
        id=purchase.id, description=purchase.description, category_id=purchase.category_id,
        amount_minor=purchase.amount_minor, purchased_on=purchase.purchased_on,
        installments_total=purchase.installments_total,
        installment_amount_minor=purchase.installment_amount_minor,
        first_installment_on=purchase.first_installment_on, counts_on=purchase.counted_on,
        kind=purchase.kind, monthly_rate_pct=float(rate) if rate is not None else None,
        remaining_minor=progress.remaining_minor,
        installments_billed=progress.installments_billed,
    )


def quote_response(quote: Quote, currency: str) -> CreditCardQuoteResponse:
    lines = [
        QuotedInstallmentResponse(
            number=number, due_on=due_on, capital_minor=line.capital_minor,
            interest_minor=line.interest_minor,
            total_minor=line.capital_minor + line.interest_minor,
        )
        for number, (due_on, line) in enumerate(quote.installments, 1)
    ]
    return CreditCardQuoteResponse(
        monthly_rate_pct=float(quote.monthly_rate_pct), installments=lines,
        total_interest_minor=sum(line.interest_minor for line in lines),
        total_minor=sum(line.total_minor for line in lines), currency=currency,
    )


def statement_response(statement: CreditCardStatement) -> CreditCardStatementResponse:
    return CreditCardStatementResponse(
        id=statement.id,
        cycle_starts_on=statement.cycle_starts_on,
        cycle_ends_on=statement.cycle_ends_on,
        opening_balance_minor=statement.opening_balance_minor,
        purchases_total_minor=statement.purchases_total_minor,
        installments_due_minor=statement.installments_due_minor,
        interest_charged_minor=statement.interest_charged_minor,
        payments_total_minor=statement.payments_total_minor,
        closing_balance_minor=statement.closing_balance_minor,
        minimum_payment_minor=statement.minimum_payment_minor,
        payment_due_on=statement.payment_due_on,
        fees_total_minor=statement.fees_total_minor,
        credit_balance_minor=statement.credit_balance_minor,
        confirmed_minimum_minor=statement.confirmed_minimum_minor,
        confirmed_total_minor=statement.confirmed_total_minor,
        confirmed_due_on=statement.confirmed_due_on,
        confirmed_at=statement.confirmed_at,
    )


def statement_detail_response(
    statement: CreditCardStatement, breakdown: StatementBreakdown | None
) -> CreditCardStatementDetailResponse:
    return CreditCardStatementDetailResponse(
        **statement_response(statement).model_dump(),
        breakdown=StatementBreakdownResponse.model_validate(breakdown) if breakdown else None,
    )


def credit_card_response(
    card: CreditCard, figures: CardFigures, currency: str
) -> CreditCardResponse:
    balance = figures.balance
    latest_statement = figures.latest_statement
    advance_rate = card.advance_rate_monthly_pct
    return CreditCardResponse(
        id=card.id, nickname=card.nickname, bank_label=card.bank_label,
        credit_limit_minor=card.credit_limit_minor,
        interest_rate_monthly_pct=float(card.interest_rate_monthly_pct),
        minimum_payment_pct=float(card.minimum_payment_pct),
        minimum_payment_floor_minor=card.minimum_payment_floor_minor,
        statement_cutoff_day=card.statement_cutoff_day,
        payment_due_days=card.payment_due_days, status=card.status, currency=currency,
        minimum_method=card.minimum_method,
        interest_from_purchase=card.interest_from_purchase,
        advance_rate_monthly_pct=float(advance_rate) if advance_rate is not None else None,
        management_fee_minor=card.management_fee_minor,
        outstanding_minor=balance.outstanding_minor,
        remaining_minimum_minor=balance.remaining_minimum_minor,
        current_cycle_balance_minor=balance.current_cycle_balance_minor,
        deferred_minor=balance.deferred_minor,
        available_minor=balance.available_minor,
        credit_used_ratio=(
            balance.used_minor / card.credit_limit_minor if card.credit_limit_minor else 0.0
        ),
        total_debt_minor=balance.total_debt_minor,
        payment_due_on=figures.payment_due_on,
        next_cutoff_on=figures.next_cutoff_on,
        next_statement_minor=figures.next_statement_minor,
        latest_statement=statement_response(latest_statement) if latest_statement else None,
    )


def own_card_response(
    card: CreditCard, figures: CardFigures, currency: str
) -> OwnCreditCardResponse:
    shared = credit_card_response(card, figures, currency)
    return OwnCreditCardResponse(
        **shared.model_dump(), network=card.network, last_four=card.last_four, expires=card.expires
    )
