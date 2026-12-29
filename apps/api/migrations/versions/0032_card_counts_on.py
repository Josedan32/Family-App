"""Give every card purchase and payment the day it counts.

Adds `counts_on` to `credit_card_purchases` and `credit_card_payments`. It is
nullable: a row without it counts on its own date, so the previous version of
the API can keep inserting. No statement is touched (INV-D-14).

Existing rows:

- Already in a statement: they keep their own date.
- A payment, or a purchase without installments, that is in no statement:
  moves to its card's open cycle.
- An installment plan: the later of its purchase date and the start of the
  cycle that was open when it was recorded, never later than its first billed
  installment, so none is billed twice. A plan with overdue installments and
  none billed yet moves to the open cycle.

To go back, revert the code and keep this migration. Dropping the column
forgets which entries were counted late in a statement that has closed since,
and upgrading again would count those a second time.

Revision ID: 0032_card_counts_on
Revises: 0031_refresh_token_sessions
"""

import sqlalchemy as sa
from alembic import op

revision = "0032_card_counts_on"
down_revision = "0031_refresh_token_sessions"
branch_labels = None
depends_on = None

OPEN_CYCLES = """
    open_cycles AS (
        SELECT c.id AS card_id,
               COALESCE(
                   (SELECT max(s.cycle_ends_on) + 1 FROM credit_card_statements s
                    WHERE s.card_id = c.id),
                   (c.created_at AT TIME ZONE h.timezone)::date
               ) AS starts_on
        FROM credit_cards c JOIN households h ON h.id = c.household_id
    )
"""

IN_A_STATEMENT = """
    EXISTS (
        SELECT 1 FROM credit_card_statements s
        WHERE s.card_id = e.card_id AND s.generated_at >= e.created_at
          AND e.{column} BETWEEN s.cycle_starts_on AND s.cycle_ends_on
    )
"""

# The opening statements 0028 wrote for legacy debts already include every
# payment moved with the debt, even those dated before the statement starts.
# An ordinary statement never adds up to that total when such a payment exists.
IN_AN_OPENING_STATEMENT = """
    EXISTS (
        SELECT 1 FROM credit_card_statements s
        WHERE s.card_id = e.card_id AND s.generated_at >= e.created_at
          AND e.paid_on < s.cycle_starts_on
          AND NOT EXISTS (
              SELECT 1 FROM credit_card_statements earlier
              WHERE earlier.card_id = s.card_id
                AND earlier.cycle_starts_on < s.cycle_starts_on
          )
          AND s.payments_total_minor = (
              SELECT sum(p.amount_minor) FROM credit_card_payments p
              WHERE p.card_id = s.card_id AND p.created_at <= s.generated_at
          )
    )
"""

PURCHASES = f"""
    WITH {OPEN_CYCLES}
    UPDATE credit_card_purchases e
    SET counts_on = CASE
        WHEN {IN_A_STATEMENT.format(column="purchased_on")} THEN e.purchased_on
        ELSE GREATEST(e.purchased_on, o.starts_on)
    END
    FROM open_cycles o
    WHERE o.card_id = e.card_id AND e.installments_total IS NULL
"""

PAYMENTS = f"""
    WITH {OPEN_CYCLES}
    UPDATE credit_card_payments e
    SET counts_on = CASE
        WHEN {IN_A_STATEMENT.format(column="paid_on")}
          OR {IN_AN_OPENING_STATEMENT} THEN e.paid_on
        ELSE GREATEST(e.paid_on, o.starts_on)
    END
    FROM open_cycles o
    WHERE o.card_id = e.card_id
"""

PLANS = f"""
    WITH {OPEN_CYCLES},
    recorded AS (
        SELECT p.id, p.card_id, p.created_at, p.first_installment_on, p.installments_total,
               COALESCE(
                   (SELECT max(s.cycle_ends_on) + 1 FROM credit_card_statements s
                    WHERE s.card_id = p.card_id AND s.generated_at < p.created_at),
                   (c.created_at AT TIME ZONE h.timezone)::date
               ) AS cycle_start
        FROM credit_card_purchases p
        JOIN credit_cards c ON c.id = p.card_id
        JOIN households h ON h.id = c.household_id
        WHERE p.installments_total IS NOT NULL
    ),
    installments AS (
        SELECT r.id, r.card_id, r.created_at, r.cycle_start,
               (r.first_installment_on + make_interval(months => i))::date AS due_on
        FROM recorded r CROSS JOIN LATERAL generate_series(0, r.installments_total - 1) i
    ),
    plans AS (
        SELECT e.id, e.cycle_start,
               min(e.due_on) FILTER (
                   WHERE {IN_A_STATEMENT.format(column="due_on")}
               ) AS first_billed_on,
               bool_or(e.due_on < e.cycle_start) AS has_overdue
        FROM installments e
        GROUP BY e.id, e.cycle_start
    )
    UPDATE credit_card_purchases e
    SET counts_on = CASE
        WHEN p.first_billed_on IS NOT NULL
            THEN LEAST(GREATEST(e.purchased_on, p.cycle_start), p.first_billed_on)
        WHEN p.has_overdue THEN GREATEST(e.purchased_on, o.starts_on)
        ELSE GREATEST(e.purchased_on, p.cycle_start)
    END
    FROM plans p, open_cycles o
    WHERE p.id = e.id AND o.card_id = e.card_id
"""


def upgrade() -> None:
    op.add_column("credit_card_purchases", sa.Column("counts_on", sa.Date(), nullable=True))
    op.add_column("credit_card_payments", sa.Column("counts_on", sa.Date(), nullable=True))
    for statement in (PURCHASES, PAYMENTS, PLANS):
        op.execute(statement)


def downgrade() -> None:
    op.drop_column("credit_card_payments", "counts_on")
    op.drop_column("credit_card_purchases", "counts_on")
