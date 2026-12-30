"""Migration 0032 against rows recorded by the previous version of the API.

Each case gets a card of its own with two closed cycles, 1-15 January and
16 January-15 February, so the open one starts on 16 February.
"""

import os
import subprocess
import sys
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine

from family_api.config import get_settings
from family_api.db.models.credit_card import CreditCard
from family_api.db.session import session_factory_for
from family_api.services import credit_cards as cards

API_ROOT = Path(__file__).resolve().parents[2]
THROWAWAY_DB = "family_migration_0032"
OPEN = date(2026, 2, 16)
AMOUNT = 30_000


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
async def database_at_0031() -> AsyncIterator[str]:
    drop = f"DROP DATABASE IF EXISTS {THROWAWAY_DB} WITH (FORCE)"
    await _admin(drop, f"CREATE DATABASE {THROWAWAY_DB}")
    try:
        _alembic("upgrade", "0031_refresh_token_sessions")
        yield _url(THROWAWAY_DB)
    finally:
        await _admin(drop)


def _noon(month: int, day: int) -> datetime:
    return datetime(2026, month, day, 17, tzinfo=UTC)


@dataclass(frozen=True)
class Case:
    name: str
    on: date
    recorded: datetime
    counts_on: date
    #: What the January and February statements already include.
    billed: tuple[int, int] = (0, 0)
    #: What the next statement has to add.
    next_statement: int = AMOUNT
    #: First installment of a plan of three, when it is one.
    first: date | None = None


CARD_CREATED = _noon(1, 1)
JAN_10, FEB_10 = date(2026, 1, 10), date(2026, 2, 10)

ENTRIES = [
    Case("counted", JAN_10, _noon(1, 10), JAN_10, (AMOUNT, 0), 0),
    Case("counted in February", FEB_10, _noon(2, 10), FEB_10, (0, AMOUNT), 0),
    Case("older than the card", date(2025, 12, 20), _noon(1, 5), OPEN),
    Case("late by one cycle", JAN_10, _noon(1, 25), OPEN),
    Case("late in the last cycle", FEB_10, _noon(2, 25), OPEN),
    Case("in the open cycle", date(2026, 2, 20), _noon(2, 20), date(2026, 2, 20)),
]

PLANS = [
    Case(
        "billed on schedule", date(2026, 1, 5), _noon(1, 5), date(2026, 1, 5),
        (AMOUNT, AMOUNT), AMOUNT, first=JAN_10,
    ),
    Case(
        "recorded in the open cycle", date(2026, 1, 5), _noon(2, 25), OPEN,
        next_statement=3 * AMOUNT, first=JAN_10,
    ),
    Case(
        "overdue and never billed", date(2025, 11, 3), _noon(1, 25), OPEN,
        next_statement=3 * AMOUNT, first=date(2025, 11, 10),
    ),
    Case(
        "not due yet", date(2026, 1, 5), _noon(1, 5), date(2026, 1, 5),
        first=date(2026, 3, 10),
    ),
    # Its January installment was never billed, but moving the plan would bill
    # February's twice, and that is the worse of the two.
    Case(
        "partly billed", date(2026, 1, 5), _noon(1, 25), date(2026, 1, 16),
        (0, AMOUNT), AMOUNT, first=JAN_10,
    ),
    Case(
        "first installment before the purchase", date(2026, 1, 18), _noon(1, 12),
        date(2026, 1, 14), (AMOUNT, AMOUNT), AMOUNT, first=date(2026, 1, 14),
    ),
]


async def _seed_member(conn: AsyncConnection) -> tuple[UUID, UUID]:
    ids = {"user": uuid4(), "hh": uuid4(), "member": uuid4()}
    for statement in (
        "INSERT INTO users (id, email, password_hash, display_name) "
        "VALUES (:user, 'cards@example.com', 'x', 'Cards')",
        "INSERT INTO households (id, name, created_by) VALUES (:hh, 'Hogar', :user)",
        "INSERT INTO household_members (id, household_id, user_id, role) "
        "VALUES (:member, :hh, :user, 'admin')",
    ):
        names = [n for n in ids if f":{n}" in statement]
        await conn.execute(text(statement), {n: ids[n] for n in names})
    return ids["hh"], ids["member"]


async def _card(
    conn: AsyncConnection, owner: tuple[UUID, UUID], created_at: datetime = CARD_CREATED
) -> UUID:
    card_id = uuid4()
    await conn.execute(
        text(
            "INSERT INTO credit_cards (id, household_id, member_id, nickname, bank_label, "
            "credit_limit_minor, interest_rate_monthly_pct, minimum_payment_pct, "
            "statement_cutoff_day, created_at) "
            "VALUES (:id, :hh, :member, 'Visa', 'Banco', 5000000, 0, 5, 15, :created)"
        ),
        {"id": card_id, "hh": owner[0], "member": owner[1], "created": created_at},
    )
    return card_id


async def _statement(
    conn: AsyncConnection, owner: tuple[UUID, UUID], card_id: UUID,
    cycle: tuple[date, date], generated_at: datetime, column: str, amount: int,
) -> None:
    totals = {
        "purchases_total_minor": 0, "installments_due_minor": 0, "payments_total_minor": 0,
        column: amount,
    }
    await conn.execute(
        text(
            "INSERT INTO credit_card_statements (id, household_id, card_id, cycle_starts_on, "
            "cycle_ends_on, generated_at, opening_balance_minor, purchases_total_minor, "
            "installments_due_minor, interest_charged_minor, payments_total_minor, "
            "closing_balance_minor, minimum_payment_minor, payment_due_on) "
            "VALUES (:id, :hh, :card, :starts, :ends, :generated, 0, :purchases_total_minor, "
            ":installments_due_minor, 0, :payments_total_minor, 0, 0, :ends)"
        ),
        {
            "id": uuid4(), "hh": owner[0], "card": card_id, "starts": cycle[0],
            "ends": cycle[1], "generated": generated_at, **totals,
        },
    )


async def _closed_cycles(
    conn: AsyncConnection, owner: tuple[UUID, UUID], card_id: UUID, column: str,
    billed: tuple[int, int],
) -> None:
    january = (date(2026, 1, 1), date(2026, 1, 15))
    february = (date(2026, 1, 16), date(2026, 2, 15))
    await _statement(conn, owner, card_id, january, _noon(1, 20), column, billed[0])
    await _statement(conn, owner, card_id, february, _noon(2, 20), column, billed[1])


async def _purchase(
    conn: AsyncConnection, owner: tuple[UUID, UUID], card_id: UUID, on: date,
    recorded: datetime, first: date | None = None,
) -> None:
    await conn.execute(
        text(
            "INSERT INTO credit_card_purchases (id, household_id, card_id, description, "
            "amount_minor, purchased_on, installments_total, installment_amount_minor, "
            "first_installment_on, created_at) "
            "VALUES (:id, :hh, :card, 'Mercado', :amount, :on, :total, :each, :first, :created)"
        ),
        {
            "id": uuid4(), "hh": owner[0], "card": card_id, "on": on, "created": recorded,
            "amount": 3 * AMOUNT if first else AMOUNT, "first": first,
            "total": 3 if first else None, "each": AMOUNT if first else None,
        },
    )


async def _payment(
    conn: AsyncConnection, owner: tuple[UUID, UUID], card_id: UUID, on: date,
    recorded: datetime, amount: int = AMOUNT,
) -> None:
    await conn.execute(
        text(
            "INSERT INTO credit_card_payments (id, household_id, card_id, amount_minor, "
            "paid_on, created_at) VALUES (:id, :hh, :card, :amount, :on, :created)"
        ),
        {
            "id": uuid4(), "hh": owner[0], "card": card_id, "amount": amount, "on": on,
            "created": recorded,
        },
    )


async def _counts_on(conn: AsyncConnection, table: str, card_id: UUID) -> list[date]:
    rows = await conn.execute(
        text(f"SELECT counts_on FROM {table} WHERE card_id = :card ORDER BY counts_on"),
        {"card": card_id},
    )
    return list(rows.scalars())


@pytest.mark.asyncio
async def test_0032_counts_every_existing_entry_once(database_at_0031: str) -> None:
    engine = create_async_engine(database_at_0031)
    seeded: list[tuple[str, str, str, Case, UUID]] = []
    async with engine.begin() as conn:
        owner = await _seed_member(conn)
        for kind, table, column, group in (
            ("purchase", "credit_card_purchases", "purchases_total_minor", ENTRIES),
            ("payment", "credit_card_payments", "payments_total_minor", ENTRIES),
            ("plan", "credit_card_purchases", "installments_due_minor", PLANS),
        ):
            for case in group:
                card_id = await _card(conn, owner)
                await _closed_cycles(conn, owner, card_id, column, case.billed)
                if kind == "payment":
                    await _payment(conn, owner, card_id, case.on, case.recorded)
                else:
                    await _purchase(conn, owner, card_id, case.on, case.recorded, case.first)
                seeded.append((kind, table, column, case, card_id))

        # Created at 8 p.m. on 19 February in Bogotá; no statement yet.
        evening = await _card(conn, owner, datetime(2026, 2, 20, 1, tzinfo=UTC))
        await _purchase(conn, owner, evening, date(2026, 2, 19), _noon(2, 21))
        await _purchase(conn, owner, evening, FEB_10, _noon(2, 21))

        # What 0028 left: an opening statement that includes both payments,
        # one of them older than the card.
        legacy = await _card(conn, owner, _noon(1, 5))
        await _payment(conn, owner, legacy, date(2025, 12, 30), _noon(1, 6), 200_000)
        await _payment(conn, owner, legacy, date(2026, 2, 1), _noon(2, 1), 300_000)
        await _statement(
            conn, owner, legacy, (date(2026, 1, 5), FEB_10), _noon(2, 10),
            "payments_total_minor", 500_000,
        )
        statements = "SELECT * FROM credit_card_statements ORDER BY id"
        frozen = (await conn.execute(text(statements))).all()

    # Up, down and up again: the second run must reach the same answer.
    _alembic("upgrade", "0032_card_counts_on")
    _alembic("downgrade", "0031_refresh_token_sessions")
    _alembic("upgrade", "0032_card_counts_on")

    async with engine.connect() as conn:
        for kind, table, _, case, card_id in seeded:
            assert await _counts_on(conn, table, card_id) == [case.counts_on], (kind, case.name)
        assert await _counts_on(conn, "credit_card_purchases", evening) == [
            date(2026, 2, 19), date(2026, 2, 19),
        ]
        assert await _counts_on(conn, "credit_card_payments", legacy) == [
            date(2025, 12, 30), date(2026, 2, 1),
        ]
        assert (await conn.execute(text(statements))).all() == frozen

    # Closing the next cycle, with today's code and schema, adds exactly what
    # was missing.
    _alembic("upgrade", "head")
    async with session_factory_for(engine)() as session:
        for kind, _, column, case, card_id in seeded:
            card = await session.get(CreditCard, card_id)
            assert card is not None
            [statement] = await cards.ensure_statements_current(session, card, date(2026, 3, 20))
            assert getattr(statement, column) == case.next_statement, (kind, case.name)
        old = await session.get(CreditCard, legacy)
        assert old is not None
        generated = await cards.ensure_statements_current(session, old, date(2026, 3, 20))
        assert [s.payments_total_minor for s in generated] == [0, 0]
    await engine.dispose()
