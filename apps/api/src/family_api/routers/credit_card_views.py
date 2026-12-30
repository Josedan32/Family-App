"""One way to turn a card and its derived figures into a response.

Both the member's own cards and another member's (at FULL visibility) read
through here, mirroring routers/debt_views.py.
"""

from family_api.db.models.credit_card import CreditCard, CreditCardStatement
from family_api.schemas.credit_card import CreditCardResponse, CreditCardStatementResponse
from family_api.services.credit_cards import CardFigures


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
    )


def credit_card_response(
    card: CreditCard, figures: CardFigures, currency: str
) -> CreditCardResponse:
    balance = figures.balance
    latest_statement = figures.latest_statement
    return CreditCardResponse(
        id=card.id, nickname=card.nickname, bank_label=card.bank_label,
        credit_limit_minor=card.credit_limit_minor,
        interest_rate_monthly_pct=float(card.interest_rate_monthly_pct),
        minimum_payment_pct=float(card.minimum_payment_pct),
        minimum_payment_floor_minor=card.minimum_payment_floor_minor,
        statement_cutoff_day=card.statement_cutoff_day,
        payment_due_days=card.payment_due_days, status=card.status, currency=currency,
        outstanding_minor=balance.outstanding_minor,
        remaining_minimum_minor=balance.remaining_minimum_minor,
        current_cycle_balance_minor=balance.current_cycle_balance_minor,
        deferred_minor=balance.deferred_minor,
        available_minor=balance.available_minor,
        credit_used_ratio=(
            balance.used_minor / card.credit_limit_minor if card.credit_limit_minor else 0.0
        ),
        latest_statement=statement_response(latest_statement) if latest_statement else None,
    )
