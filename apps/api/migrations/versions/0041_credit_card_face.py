"""What is printed on a credit card: network, last four digits and expiry.

Three nullable columns, never the full number. To go back, revert the code and
keep this migration; downgrading loses what members typed.

Revision ID: 0041_credit_card_face
Revises: 0040_recurring_rules
"""

import sqlalchemy as sa
from alembic import op

revision = "0041_credit_card_face"
down_revision = "0040_recurring_rules"
branch_labels = None
depends_on = None

COLUMNS = {
    "network": (sa.String(10), "network IN ('visa', 'mastercard', 'amex')"),
    "last_four": (sa.String(4), "last_four ~ '^[0-9]{4}$'"),
    "expires": (sa.String(5), "expires ~ '^(0[1-9]|1[0-2])/[0-9]{2}$'"),
}


def upgrade() -> None:
    for name, (kind, check) in COLUMNS.items():
        op.add_column("credit_cards", sa.Column(name, kind, nullable=True))
        op.create_check_constraint(f"ck_credit_card_{name}", "credit_cards", check)


def downgrade() -> None:
    for name in COLUMNS:
        op.drop_constraint(f"ck_credit_card_{name}", "credit_cards", type_="check")
        op.drop_column("credit_cards", name)
