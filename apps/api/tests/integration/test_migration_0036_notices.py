"""Migration 0036 goes up, down and up again, and leaves one head."""

import os
import subprocess
import sys
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine

from family_api.config import get_settings

API_ROOT = Path(__file__).resolve().parents[2]
THROWAWAY_DB = "family_migration_0036"
BEFORE = "0035_card_plans"
AFTER = "0036_notices"


def _url(database: str) -> str:
    url = make_url(get_settings().test_database_url).set(database=database)
    return url.render_as_string(hide_password=False)


def _alembic(*command: str) -> str:
    result = subprocess.run(
        [sys.executable, "-m", "alembic", *command],
        cwd=API_ROOT,
        env={**os.environ, "DATABASE_URL": _url(THROWAWAY_DB)},
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr[-1500:]
    return result.stdout


async def _run(database: str, *statements: str) -> list:
    engine = create_async_engine(_url(database), isolation_level="AUTOCOMMIT")
    rows: list = []
    async with engine.connect() as conn:
        for statement in statements:
            result = await conn.execute(text(statement))
            rows = list(result) if result.returns_rows else []
    await engine.dispose()
    return rows


@pytest_asyncio.fixture
async def database_before() -> AsyncIterator[None]:
    drop = f"DROP DATABASE IF EXISTS {THROWAWAY_DB} WITH (FORCE)"
    await _run("postgres", drop, f"CREATE DATABASE {THROWAWAY_DB}")
    try:
        _alembic("upgrade", BEFORE)
        yield
    finally:
        await _run("postgres", drop)


@pytest.mark.asyncio
async def test_up_down_and_up_again(database_before: None) -> None:
    # As the previous version of the API writes it.
    await _run(
        THROWAWAY_DB,
        "INSERT INTO users (id, email, password_hash, display_name)"
        " VALUES (gen_random_uuid(), 'before@example.com', 'x', 'Before')",
    )
    enabled = "SELECT notice_emails_enabled FROM users"
    table = "SELECT to_regclass('notice_log') IS NOT NULL"

    _alembic("upgrade", AFTER)
    assert [tuple(r) for r in await _run(THROWAWAY_DB, enabled)] == [(False,)]
    assert [tuple(r) for r in await _run(THROWAWAY_DB, table)] == [(True,)]

    _alembic("downgrade", BEFORE)
    assert [tuple(r) for r in await _run(THROWAWAY_DB, table)] == [(False,)]
    assert [tuple(r) for r in await _run(THROWAWAY_DB, "SELECT email FROM users")] == [
        ("before@example.com",)
    ]

    _alembic("upgrade", AFTER)
    assert [tuple(r) for r in await _run(THROWAWAY_DB, enabled)] == [(False,)]


def test_there_is_a_single_head() -> None:
    assert len(_alembic("heads").split("\n")[:-1]) == 1
