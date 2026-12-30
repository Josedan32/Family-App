"""Migration 0035: what the previous version of the API wrote, and still
writes while the new one is being deployed, keeps working."""

import os
import subprocess
import sys
from collections.abc import AsyncIterator
from pathlib import Path
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine

from family_api.config import get_settings

API_ROOT = Path(__file__).resolve().parents[2]
THROWAWAY_DB = "family_migration_0035"
BEFORE = "0034_password_reset_tokens"
AFTER = "0035_card_plans"

NEW_COLUMNS = {
    "credit_cards": {
        "minimum_method": "installments", "interest_from_purchase": False,
        "advance_rate_monthly_pct": None, "management_fee_minor": None,
    },
    "credit_card_purchases": {
        "kind": "purchase", "monthly_rate_pct": None, "settled_by_payment_id": None,
    },
    "credit_card_statements": {
        "fees_total_minor": 0, "credit_balance_minor": 0, "confirmed_minimum_minor": None,
        "confirmed_total_minor": None, "confirmed_due_on": None, "confirmed_at": None,
    },
}


def _url(database: str) -> str:
    url = make_url(get_settings().test_database_url).set(database=database)
    return url.render_as_string(hide_password=False)


def _alembic(*command: str) -> None:
    result = subprocess.run(
        [sys.executable, "-m", "alembic", *command],
        cwd=API_ROOT,
        env={**os.environ, "DATABASE_URL": _url(THROWAWAY_DB)},
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr[-1500:]


async def _admin(*statements: str) -> None:
    admin = create_async_engine(_url("postgres"), isolation_level="AUTOCOMMIT")
    async with admin.connect() as conn:
        for statement in statements:
            await conn.execute(text(statement))
    await admin.dispose()


@pytest_asyncio.fixture
async def database_before() -> AsyncIterator[str]:
    drop = f"DROP DATABASE IF EXISTS {THROWAWAY_DB} WITH (FORCE)"
    await _admin(drop, f"CREATE DATABASE {THROWAWAY_DB}")
    try:
        _alembic("upgrade", BEFORE)
        yield _url(THROWAWAY_DB)
    finally:
        await _admin(drop)


async def _insert_as_the_previous_version(conn: AsyncConnection, email: str) -> UUID:
    ids = {name: uuid4() for name in ("usr", "hh", "member", "card", "row")}
    for statement in (
        "INSERT INTO users (id, email, password_hash, display_name) "
        "VALUES (:usr, :email, 'x', 'Cards')",
        "INSERT INTO households (id, name, created_by) VALUES (:hh, 'Hogar', :usr)",
        "INSERT INTO household_members (id, household_id, user_id, role) "
        "VALUES (:member, :hh, :usr, 'admin')",
        "INSERT INTO credit_cards (id, household_id, member_id, nickname, bank_label, "
        "credit_limit_minor, interest_rate_monthly_pct, minimum_payment_pct, "
        "statement_cutoff_day) VALUES (:card, :hh, :member, 'Principal', 'Banco', 1000, 2, 5, 15)",
        "INSERT INTO credit_card_purchases (id, household_id, card_id, description, "
        "amount_minor, purchased_on, installments_total, installment_amount_minor, "
        "first_installment_on) "
        "VALUES (:row, :hh, :card, 'Compra', 300, '2026-01-10', 3, 100, '2026-01-15')",
        "INSERT INTO credit_card_payments (id, household_id, card_id, amount_minor, paid_on) "
        "VALUES (:row, :hh, :card, 100, '2026-01-12')",
        "INSERT INTO credit_card_statements (id, household_id, card_id, cycle_starts_on, "
        "cycle_ends_on, opening_balance_minor, purchases_total_minor, installments_due_minor, "
        "interest_charged_minor, payments_total_minor, closing_balance_minor, "
        "minimum_payment_minor, payment_due_on) VALUES (:row, :hh, :card, '2026-01-01', "
        "'2026-01-15', 0, 0, 100, 0, 100, 0, 0, '2026-01-30')",
    ):
        values: dict[str, object] = {n: v for n, v in ids.items() if f":{n}" in statement}
        if ":email" in statement:
            values["email"] = email
        await conn.execute(text(statement), values)
    return ids["card"]


async def _new_values(conn: AsyncConnection, card_id: UUID) -> dict[str, dict[str, object]]:
    found = {}
    for table, columns in NEW_COLUMNS.items():
        key = "id" if table == "credit_cards" else "card_id"
        row = await conn.execute(
            text(f"SELECT {', '.join(columns)} FROM {table} WHERE {key} = :card"),
            {"card": card_id},
        )
        found[table] = dict(row.mappings().one())
    return found


@pytest.mark.asyncio
async def test_0035_goes_up_down_and_up_with_rows_of_the_previous_version(
    database_before: str,
) -> None:
    engine = create_async_engine(database_before)
    async with engine.begin() as conn:
        old = await _insert_as_the_previous_version(conn, "before@example.com")
    await engine.dispose()

    _alembic("upgrade", AFTER)
    async with engine.begin() as conn:
        assert await _new_values(conn, old) == NEW_COLUMNS
        during = await _insert_as_the_previous_version(conn, "during@example.com")
        assert await _new_values(conn, during) == NEW_COLUMNS
        await conn.execute(
            text("UPDATE credit_cards SET statement_cutoff_day = 31 WHERE id = :card"),
            {"card": old},
        )
    await engine.dispose()

    _alembic("downgrade", BEFORE)
    async with engine.begin() as conn:
        # The previous version only takes days that every month has.
        assert await conn.scalar(
            text("SELECT statement_cutoff_day FROM credit_cards WHERE id = :card"), {"card": old}
        ) == 28
    await engine.dispose()

    _alembic("upgrade", AFTER)
    async with engine.begin() as conn:
        assert await _new_values(conn, old) == NEW_COLUMNS

        # Deleting the payment that settled a plan reactivates it.
        await conn.execute(
            text(
                "UPDATE credit_card_purchases p SET settled_by_payment_id = "
                "(SELECT id FROM credit_card_payments y WHERE y.card_id = p.card_id)"
            )
        )
        await conn.execute(text("DELETE FROM credit_card_payments"))
        assert await _new_values(conn, old) == NEW_COLUMNS
    await engine.dispose()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "change",
    [
        "UPDATE credit_cards SET statement_cutoff_day = 32",
        "UPDATE credit_cards SET management_fee_minor = 0",
        "UPDATE credit_cards SET advance_rate_monthly_pct = -1",
        "UPDATE credit_card_purchases SET monthly_rate_pct = -1",
        "UPDATE credit_card_statements SET credit_balance_minor = -1",
        "UPDATE credit_card_statements SET confirmed_total_minor = 100",
    ],
)
async def test_0035_rejects_impossible_figures(database_before: str, change: str) -> None:
    _alembic("upgrade", AFTER)
    engine = create_async_engine(database_before)
    async with engine.begin() as conn:
        await _insert_as_the_previous_version(conn, "checks@example.com")
    with pytest.raises(IntegrityError):
        async with engine.begin() as conn:
            await conn.execute(text(change))
    await engine.dispose()
