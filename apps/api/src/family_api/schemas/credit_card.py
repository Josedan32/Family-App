from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from family_api.schemas.amounts import AmountOrZero, PositiveAmount
from family_api.schemas.transaction import PlanPlaceFields

MinimumMethod = Literal["installments", "percentage"]
PurchaseKind = Literal["purchase", "advance", "charge", "opening"]
CardNetwork = Literal["visa", "mastercard", "amex"]
LAST_FOUR = r"^[0-9]{4}$"
EXPIRES = r"^(0[1-9]|1[0-2])/[0-9]{2}$"


class CreateCreditCardRequest(BaseModel):
    nickname: str = Field(min_length=1, max_length=120)
    bank_label: str = Field(min_length=1, max_length=120)
    credit_limit_minor: PositiveAmount
    interest_rate_monthly_pct: float = Field(ge=0, le=999.99)
    minimum_payment_pct: float = Field(ge=0, le=999.99)
    minimum_payment_floor_minor: PositiveAmount | None = None
    statement_cutoff_day: int = Field(ge=1, le=31)
    payment_due_days: int = Field(default=15, gt=0)
    minimum_method: MinimumMethod = "installments"
    interest_from_purchase: bool = False
    advance_rate_monthly_pct: float | None = Field(default=None, ge=0, le=999.99)
    management_fee_minor: PositiveAmount | None = None
    network: CardNetwork | None = None
    last_four: str | None = Field(default=None, pattern=LAST_FOUR)
    expires: str | None = Field(default=None, pattern=EXPIRES)


class UpdateCreditCardRequest(BaseModel):
    """Only the fields sent change. The nullable ones accept null."""

    nickname: str | None = Field(default=None, min_length=1, max_length=120)
    bank_label: str | None = Field(default=None, min_length=1, max_length=120)
    credit_limit_minor: PositiveAmount | None = None
    interest_rate_monthly_pct: float | None = Field(default=None, ge=0, le=999.99)
    advance_rate_monthly_pct: float | None = Field(default=None, ge=0, le=999.99)
    statement_cutoff_day: int | None = Field(default=None, ge=1, le=31)
    payment_due_days: int | None = Field(default=None, gt=0)
    minimum_method: MinimumMethod | None = None
    minimum_payment_pct: float | None = Field(default=None, ge=0, le=999.99)
    minimum_payment_floor_minor: PositiveAmount | None = None
    management_fee_minor: PositiveAmount | None = None
    interest_from_purchase: bool | None = None
    status: Literal["active", "cancelled"] | None = None
    network: CardNetwork | None = None
    last_four: str | None = Field(default=None, pattern=LAST_FOUR)
    expires: str | None = Field(default=None, pattern=EXPIRES)

    @model_validator(mode="after")
    def only_optional_terms_are_cleared(self) -> "UpdateCreditCardRequest":
        clearable = {
            "advance_rate_monthly_pct", "management_fee_minor", "minimum_payment_floor_minor",
            "network", "last_four", "expires",
        }
        for name in self.model_fields_set - clearable:
            if getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        return self


def _assert_plan_fits(kind: str, amount_minor: int, installments_total: int | None) -> None:
    if installments_total is None:
        return
    if kind == "charge" and installments_total > 1:
        raise ValueError("A charge is billed whole, in one installment")
    if installments_total > amount_minor:
        raise ValueError("The amount does not reach for that many installments")


class QuoteCreditCardPurchaseRequest(BaseModel):
    card_id: UUID
    amount_minor: PositiveAmount
    kind: PurchaseKind = "purchase"
    purchased_on: date
    installments_total: int = Field(default=1, gt=0, le=60)
    billed_next: bool = False

    @model_validator(mode="after")
    def plan_fits(self) -> "QuoteCreditCardPurchaseRequest":
        _assert_plan_fits(self.kind, self.amount_minor, self.installments_total)
        return self


class QuotedInstallmentResponse(BaseModel):
    number: int
    due_on: date
    capital_minor: int
    interest_minor: int
    total_minor: int


class CreditCardQuoteResponse(BaseModel):
    monthly_rate_pct: float
    installments: list[QuotedInstallmentResponse]
    total_interest_minor: int
    total_minor: int
    currency: str


class BankFiguresRequest(BaseModel):
    minimum_payment_minor: AmountOrZero
    total_payment_minor: AmountOrZero
    payment_due_on: date
    # Purchases and payments dated by the cut-off that the bank left for the
    # next statement.
    billed_next: list[UUID] = Field(default_factory=list)

    @model_validator(mode="after")
    def total_covers_the_minimum(self) -> "BankFiguresRequest":
        if self.total_payment_minor < self.minimum_payment_minor:
            raise ValueError("The total payment cannot be below the minimum")
        return self


class CreateCreditCardPurchaseRequest(PlanPlaceFields):
    description: str = Field(min_length=1, max_length=200)
    category_id: UUID | None = None
    amount_minor: PositiveAmount
    purchased_on: date
    kind: PurchaseKind = "purchase"
    installments_total: int | None = Field(default=None, gt=0, le=60)
    installment_amount_minor: PositiveAmount | None = None
    first_installment_on: date | None = None
    # Dated by a cut-off the bank confirmed, but not in that statement.
    billed_next: bool = False

    @model_validator(mode="after")
    def plan_is_whole(self) -> "CreateCreditCardPurchaseRequest":
        """Either only `installments_total`, and the server works out the rest,
        or the three fields of a plan without a rate."""
        fixed = [self.installment_amount_minor, self.first_installment_on]
        if any(v is not None for v in fixed):
            if self.installments_total is None or any(v is None for v in fixed):
                raise ValueError(
                    "installment_amount_minor and first_installment_on go together "
                    "with installments_total"
                )
            if self.kind != "purchase":
                raise ValueError("Only a purchase can fix its installments")
            return self
        _assert_plan_fits(self.kind, self.amount_minor, self.installments_total)
        return self


class CreateCreditCardPaymentRequest(BaseModel):
    amount_minor: PositiveAmount
    paid_on: date
    note: str | None = None
    settles_all: bool = False
    # Dated by a cut-off the bank confirmed, but not in that statement.
    billed_next: bool = False


class CreditCardPurchaseResponse(BaseModel):
    id: UUID
    description: str
    category_id: UUID | None
    amount_minor: int
    purchased_on: date
    installments_total: int | None
    installment_amount_minor: int | None
    first_installment_on: date | None
    # The day it counts toward a cycle: later than `purchased_on` when that
    # cycle had already closed.
    counts_on: date
    kind: str
    # Null: it bills a fixed amount, with no interest on top.
    monthly_rate_pct: float | None
    # Capital no statement has billed yet.
    remaining_minor: int
    installments_billed: int


class CreditCardPaymentResponse(BaseModel):
    id: UUID
    amount_minor: int
    paid_on: date
    note: str | None
    counts_on: date


class CreditCardStatementResponse(BaseModel):
    id: UUID
    cycle_starts_on: date
    cycle_ends_on: date
    opening_balance_minor: int
    purchases_total_minor: int
    installments_due_minor: int
    interest_charged_minor: int
    payments_total_minor: int
    closing_balance_minor: int
    minimum_payment_minor: int
    payment_due_on: date
    fees_total_minor: int
    # Paid over everything billed. It lowers the next statement.
    credit_balance_minor: int
    # The bank's own figures, when they were confirmed.
    confirmed_minimum_minor: int | None
    confirmed_total_minor: int | None
    confirmed_due_on: date | None
    confirmed_at: datetime | None


class StatementCategoryResponse(BaseModel):
    """`category_id` is null for what has no category."""

    model_config = ConfigDict(from_attributes=True)

    category_id: UUID | None
    name: str
    amount_minor: int
    share_bp: int


class StatementBreakdownResponse(BaseModel):
    """What the cycle added. Payments and the balance before it are not here,
    so it does not add up to the statement's total."""

    model_config = ConfigDict(from_attributes=True)

    spent_minor: int
    bank_minor: int
    interest_minor: int
    fees_minor: int
    categories: list[StatementCategoryResponse]


class CreditCardStatementDetailResponse(CreditCardStatementResponse):
    # Null when the entries recorded do not explain the statement.
    breakdown: StatementBreakdownResponse | None


class CreditCardResponse(BaseModel):
    id: UUID
    nickname: str
    bank_label: str
    credit_limit_minor: int
    interest_rate_monthly_pct: float
    minimum_payment_pct: float
    minimum_payment_floor_minor: int | None
    statement_cutoff_day: int
    payment_due_days: int
    status: str
    minimum_method: str
    interest_from_purchase: bool
    advance_rate_monthly_pct: float | None
    management_fee_minor: int | None
    currency: str
    # Left to pay of the latest statement and of its minimum payment.
    outstanding_minor: int
    remaining_minimum_minor: int
    # New charges of the open cycle; the statement's balance is not in here.
    current_cycle_balance_minor: int
    # Capital of installment purchases that has not fallen due yet.
    deferred_minor: int
    available_minor: int
    credit_used_ratio: float
    # Left to pay, the open cycle and the deferred capital, less any credit.
    total_debt_minor: int
    # The bank's limit date when it was confirmed, or the statement's.
    payment_due_on: date | None
    next_cutoff_on: date
    # What the next statement will add if nothing else is bought.
    next_statement_minor: int
    latest_statement: CreditCardStatementResponse | None


class OwnCreditCardResponse(CreditCardResponse):
    """Plus the face of the card, which only its owner is told."""

    network: CardNetwork | None
    last_four: str | None
    expires: str | None


class CreditCardDetailResponse(OwnCreditCardResponse):
    purchases: list[CreditCardPurchaseResponse]
    payments: list[CreditCardPaymentResponse]
    statements: list[CreditCardStatementDetailResponse]


class CreditCardSummaryResponse(BaseModel):
    """Total outstanding across cards only. No nicknames, no bank labels."""

    total_outstanding_minor: int
    currency: str
