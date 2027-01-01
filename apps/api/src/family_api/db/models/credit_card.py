from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    false,
    func,
)
from sqlalchemy.dialects.postgresql import ENUM as PgEnum
from sqlalchemy.dialects.postgresql import UUID as PgUUID
from sqlalchemy.orm import Mapped, mapped_column

from family_api.db.base import Base, TimestampMixin
from family_api.db.models.plan import PlanLinked

credit_card_status = PgEnum("active", "cancelled", name="credit_card_status", create_type=False)
credit_card_minimum_method = PgEnum(
    "installments", "percentage", name="credit_card_minimum_method", create_type=False
)
credit_card_purchase_kind = PgEnum(
    "purchase", "advance", "charge", "opening",
    name="credit_card_purchase_kind", create_type=False,
)


class CreditCard(Base, TimestampMixin):
    """A revolving credit card. Not a `Debt` — see docs/glossary.md §2."""

    __tablename__ = "credit_cards"
    __table_args__ = (
        CheckConstraint("credit_limit_minor > 0", name="ck_credit_card_limit_positive"),
        CheckConstraint("interest_rate_monthly_pct >= 0", name="ck_credit_card_rate_nonneg"),
        CheckConstraint("minimum_payment_pct >= 0", name="ck_credit_card_min_pct_nonneg"),
        CheckConstraint(
            "minimum_payment_floor_minor IS NULL OR minimum_payment_floor_minor > 0",
            name="ck_credit_card_floor_positive",
        ),
        CheckConstraint(
            "statement_cutoff_day BETWEEN 1 AND 31", name="ck_credit_card_cutoff_day"
        ),
        CheckConstraint("payment_due_days > 0", name="ck_credit_card_due_days_positive"),
        CheckConstraint(
            "advance_rate_monthly_pct IS NULL OR advance_rate_monthly_pct >= 0",
            name="ck_credit_card_advance_rate_nonneg",
        ),
        CheckConstraint(
            "management_fee_minor IS NULL OR management_fee_minor > 0",
            name="ck_credit_card_fee_positive",
        ),
        CheckConstraint(
            "network IN ('visa', 'mastercard', 'amex')", name="ck_credit_card_network"
        ),
        CheckConstraint("last_four ~ '^[0-9]{4}$'", name="ck_credit_card_last_four"),
        CheckConstraint(
            "expires ~ '^(0[1-9]|1[0-2])/[0-9]{2}$'", name="ck_credit_card_expires"
        ),
    )

    id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), primary_key=True)
    household_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("households.id", ondelete="CASCADE"), nullable=False
    )
    member_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True),
        ForeignKey("household_members.id", ondelete="RESTRICT"),
        nullable=False,
    )
    nickname: Mapped[str] = mapped_column(String(120), nullable=False)
    bank_label: Mapped[str] = mapped_column(String(120), nullable=False)
    credit_limit_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    interest_rate_monthly_pct: Mapped[float] = mapped_column(Numeric(5, 2), nullable=False)
    minimum_payment_pct: Mapped[float] = mapped_column(Numeric(5, 2), nullable=False)
    minimum_payment_floor_minor: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    statement_cutoff_day: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    payment_due_days: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="15")
    status: Mapped[str] = mapped_column(credit_card_status, nullable=False, server_default="active")
    minimum_method: Mapped[str] = mapped_column(
        credit_card_minimum_method, nullable=False, server_default="installments"
    )
    interest_from_purchase: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=false()
    )
    # Empty means advances pay the ordinary rate.
    advance_rate_monthly_pct: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    management_fee_minor: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # The face of the card, to tell it apart. Never the full number.
    network: Mapped[str | None] = mapped_column(String(10), nullable=True)
    last_four: Mapped[str | None] = mapped_column(String(4), nullable=True)
    expires: Mapped[str | None] = mapped_column(String(5), nullable=True)


class CreditCardPurchase(PlanLinked, Base, TimestampMixin):
    __tablename__ = "credit_card_purchases"
    __table_args__ = (
        CheckConstraint("amount_minor > 0", name="ck_ccp_amount_positive"),
        CheckConstraint(
            "installments_total IS NULL AND installment_amount_minor IS NULL "
            "AND first_installment_on IS NULL "
            "OR installments_total IS NOT NULL AND installment_amount_minor IS NOT NULL "
            "AND first_installment_on IS NOT NULL",
            name="ck_ccp_installment_plan_complete",
        ),
        CheckConstraint(
            "installments_total IS NULL OR installments_total > 0",
            name="ck_ccp_installments_positive",
        ),
        CheckConstraint(
            "installment_amount_minor IS NULL OR installment_amount_minor > 0",
            name="ck_ccp_installment_amount_positive",
        ),
        CheckConstraint(
            "monthly_rate_pct IS NULL OR monthly_rate_pct >= 0", name="ck_ccp_rate_nonneg"
        ),
        CheckConstraint("extract(day FROM plan_month) = 1", name="ck_ccp_plan_month"),
        Index("ix_ccp_card_purchased_on", "card_id", "purchased_on"),
    )

    id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), primary_key=True)
    household_id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), nullable=False)
    card_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("credit_cards.id", ondelete="CASCADE"), nullable=False
    )
    description: Mapped[str] = mapped_column(Text, nullable=False)
    category_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("categories.id", ondelete="RESTRICT"), nullable=True
    )
    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    purchased_on: Mapped[date] = mapped_column(Date, nullable=False)
    installments_total: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    installment_amount_minor: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    first_installment_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    # When it counts toward a cycle. Empty means on its own date.
    counts_on: Mapped[date | None] = mapped_column(Date, nullable=True)

    kind: Mapped[str] = mapped_column(
        credit_card_purchase_kind, nullable=False, server_default="purchase"
    )
    # The card's rate when it was recorded. Empty means the purchase bills
    # `installment_amount_minor` as it is, with no interest on top.
    monthly_rate_pct: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    settled_by_payment_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True),
        ForeignKey(
            "credit_card_payments.id", name="fk_ccp_settled_by_payment", ondelete="SET NULL"
        ),
        nullable=True,
    )

    @property
    def counted_on(self) -> date:
        return self.counts_on or self.purchased_on


class CreditCardPayment(Base, TimestampMixin):
    __tablename__ = "credit_card_payments"
    __table_args__ = (
        CheckConstraint("amount_minor > 0", name="ck_ccpay_amount_positive"),
        Index("ix_ccpay_card_paid_on", "card_id", "paid_on"),
    )

    id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), primary_key=True)
    household_id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), nullable=False)
    card_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("credit_cards.id", ondelete="CASCADE"), nullable=False
    )
    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    paid_on: Mapped[date] = mapped_column(Date, nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # When it counts toward a cycle. Empty means on its own date.
    counts_on: Mapped[date | None] = mapped_column(Date, nullable=True)

    @property
    def counted_on(self) -> date:
        return self.counts_on or self.paid_on


class CreditCardStatement(Base):
    """Calculated once and never again (FR-M2-27). Only the `confirmed_*`
    columns, the bank's own figures, are written afterwards (INV-D-14)."""

    __tablename__ = "credit_card_statements"
    __table_args__ = (
        UniqueConstraint("card_id", "cycle_starts_on", name="uq_ccs_card_cycle"),
        Index("ix_ccs_card_cycle_desc", "card_id", "cycle_starts_on"),
        CheckConstraint("opening_balance_minor >= 0", name="ck_ccs_opening_nonneg"),
        CheckConstraint("purchases_total_minor >= 0", name="ck_ccs_purchases_nonneg"),
        CheckConstraint("installments_due_minor >= 0", name="ck_ccs_installments_nonneg"),
        CheckConstraint("interest_charged_minor >= 0", name="ck_ccs_interest_nonneg"),
        CheckConstraint("payments_total_minor >= 0", name="ck_ccs_payments_nonneg"),
        CheckConstraint("closing_balance_minor >= 0", name="ck_ccs_closing_nonneg"),
        CheckConstraint("minimum_payment_minor >= 0", name="ck_ccs_minpay_nonneg"),
        CheckConstraint("fees_total_minor >= 0", name="ck_ccs_fees_nonneg"),
        CheckConstraint("credit_balance_minor >= 0", name="ck_ccs_credit_nonneg"),
        CheckConstraint(
            "confirmed_minimum_minor >= 0 AND confirmed_total_minor >= 0",
            name="ck_ccs_confirmed_nonneg",
        ),
        CheckConstraint(
            "num_nonnulls(confirmed_minimum_minor, confirmed_total_minor, "
            "confirmed_due_on, confirmed_at) IN (0, 4)",
            name="ck_ccs_confirmed_complete",
        ),
    )

    id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), primary_key=True)
    household_id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), nullable=False)
    card_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("credit_cards.id", ondelete="CASCADE"), nullable=False
    )
    cycle_starts_on: Mapped[date] = mapped_column(Date, nullable=False)
    cycle_ends_on: Mapped[date] = mapped_column(Date, nullable=False)
    generated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    opening_balance_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    purchases_total_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    installments_due_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    interest_charged_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    payments_total_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    closing_balance_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    minimum_payment_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    payment_due_on: Mapped[date] = mapped_column(Date, nullable=False)
    fees_total_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    # What was paid over everything billed. It lowers the next statement.
    credit_balance_minor: Mapped[int] = mapped_column(
        BigInteger, nullable=False, server_default="0"
    )
    confirmed_minimum_minor: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    confirmed_total_minor: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    confirmed_due_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
