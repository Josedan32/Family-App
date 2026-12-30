"""Purchase plans, fees and the bank's own figures for credit cards.

Every column has a default or is nullable, so the previous version of the API
can keep inserting. No statement is recalculated (INV-D-14), and a purchase
without `monthly_rate_pct` keeps billing exactly as it did.

To go back, revert the code and keep this migration. Downgrading forgets each
purchase's rate and kind and every confirmed figure, and moves cut-off days
after the 28th to the 28th.

Revision ID: 0035_card_plans
Revises: 0034_password_reset_tokens
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ENUM

revision = "0035_card_plans"
down_revision = "0034_password_reset_tokens"
branch_labels = None
depends_on = None

MINIMUM_METHOD = ENUM(
    "installments", "percentage", name="credit_card_minimum_method", create_type=False
)
PURCHASE_KIND = ENUM(
    "purchase", "advance", "charge", "opening",
    name="credit_card_purchase_kind", create_type=False,
)

CHECKS = [
    (
        "credit_cards", "ck_credit_card_advance_rate_nonneg",
        "advance_rate_monthly_pct IS NULL OR advance_rate_monthly_pct >= 0",
    ),
    (
        "credit_cards", "ck_credit_card_fee_positive",
        "management_fee_minor IS NULL OR management_fee_minor > 0",
    ),
    (
        "credit_card_purchases", "ck_ccp_rate_nonneg",
        "monthly_rate_pct IS NULL OR monthly_rate_pct >= 0",
    ),
    ("credit_card_statements", "ck_ccs_fees_nonneg", "fees_total_minor >= 0"),
    ("credit_card_statements", "ck_ccs_credit_nonneg", "credit_balance_minor >= 0"),
    (
        "credit_card_statements", "ck_ccs_confirmed_nonneg",
        "confirmed_minimum_minor >= 0 AND confirmed_total_minor >= 0",
    ),
    (
        "credit_card_statements", "ck_ccs_confirmed_complete",
        "num_nonnulls(confirmed_minimum_minor, confirmed_total_minor, "
        "confirmed_due_on, confirmed_at) IN (0, 4)",
    ),
]


def _replace_cutoff_check(last_day: int) -> None:
    op.drop_constraint("ck_credit_card_cutoff_day", "credit_cards", type_="check")
    op.create_check_constraint(
        "ck_credit_card_cutoff_day", "credit_cards",
        f"statement_cutoff_day BETWEEN 1 AND {last_day}",
    )


def upgrade() -> None:
    op.execute("CREATE TYPE credit_card_minimum_method AS ENUM ('installments', 'percentage')")
    op.execute(
        "CREATE TYPE credit_card_purchase_kind AS ENUM "
        "('purchase', 'advance', 'charge', 'opening')"
    )

    op.add_column(
        "credit_cards",
        sa.Column(
            "minimum_method", MINIMUM_METHOD, nullable=False, server_default="installments"
        ),
    )
    op.add_column(
        "credit_cards",
        sa.Column(
            "interest_from_purchase", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
    )
    op.add_column(
        "credit_cards", sa.Column("advance_rate_monthly_pct", sa.Numeric(5, 2), nullable=True)
    )
    op.add_column(
        "credit_cards", sa.Column("management_fee_minor", sa.BigInteger(), nullable=True)
    )
    _replace_cutoff_check(31)

    op.add_column(
        "credit_card_purchases",
        sa.Column("kind", PURCHASE_KIND, nullable=False, server_default="purchase"),
    )
    op.add_column(
        "credit_card_purchases", sa.Column("monthly_rate_pct", sa.Numeric(5, 2), nullable=True)
    )
    op.add_column(
        "credit_card_purchases",
        sa.Column(
            "settled_by_payment_id",
            sa.UUID(),
            sa.ForeignKey(
                "credit_card_payments.id",
                name="fk_ccp_settled_by_payment",
                ondelete="SET NULL",
            ),
            nullable=True,
        ),
    )

    for name in ("fees_total_minor", "credit_balance_minor"):
        op.add_column(
            "credit_card_statements",
            sa.Column(name, sa.BigInteger(), nullable=False, server_default="0"),
        )
    for name in ("confirmed_minimum_minor", "confirmed_total_minor"):
        op.add_column("credit_card_statements", sa.Column(name, sa.BigInteger(), nullable=True))
    op.add_column("credit_card_statements", sa.Column("confirmed_due_on", sa.Date(), nullable=True))
    op.add_column(
        "credit_card_statements",
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
    )

    for table, name, condition in CHECKS:
        op.create_check_constraint(name, table, condition)


def downgrade() -> None:
    for table, name, _ in reversed(CHECKS):
        op.drop_constraint(name, table, type_="check")

    for name in (
        "confirmed_at", "confirmed_due_on", "confirmed_total_minor", "confirmed_minimum_minor",
        "credit_balance_minor", "fees_total_minor",
    ):
        op.drop_column("credit_card_statements", name)
    for name in ("settled_by_payment_id", "monthly_rate_pct", "kind"):
        op.drop_column("credit_card_purchases", name)

    op.execute("UPDATE credit_cards SET statement_cutoff_day = 28 WHERE statement_cutoff_day > 28")
    _replace_cutoff_check(28)
    for name in (
        "management_fee_minor", "advance_rate_monthly_pct", "interest_from_purchase",
        "minimum_method",
    ):
        op.drop_column("credit_cards", name)

    op.execute("DROP TYPE credit_card_purchase_kind")
    op.execute("DROP TYPE credit_card_minimum_method")
