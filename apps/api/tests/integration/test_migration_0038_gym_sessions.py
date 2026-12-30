"""Migration 0038 goes up, down and up again, converts the routines and leaves one head."""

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
THROWAWAY_DB = "family_migration_0038"
BEFORE = "0037_gym"
AFTER = "0038_gym_sessions"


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
    # A routine of the previous version stays through all of it.
    await _run(
        THROWAWAY_DB,
        "INSERT INTO users (id, email, password_hash, display_name)"
        " VALUES (gen_random_uuid(), 'before@example.com', 'x', 'Before')",
        "INSERT INTO households (id, name, created_by)"
        " SELECT gen_random_uuid(), 'Hogar', id FROM users",
        "INSERT INTO household_members (id, household_id, user_id, role)"
        " SELECT gen_random_uuid(), h.id, u.id, 'admin' FROM households h, users u",
        "INSERT INTO gym_routines (id, household_id, member_id, name)"
        " SELECT gen_random_uuid(), household_id, id, 'Pierna' FROM household_members",
        "INSERT INTO gym_routine_exercises (id, household_id, member_id, routine_id, position,"
        " exercise_key, sets, target_min, target_max, failure_sets, rest_seconds, start_weight_g)"
        " SELECT gen_random_uuid(), household_id, member_id, id, v.*"
        " FROM gym_routines CROSS JOIN (VALUES"
        " (0, 'Barbell_Squat', 4, 8, 12, 2, 120, 7938),"
        " (1, 'Plank', 1, NULL, NULL, 0, NULL, NULL)) v",
    )
    planned = (
        "SELECT e.position, s.position, s.kind::text, s.target_min, s.target_max,"
        " s.weight_g, s.to_failure"
        " FROM gym_routine_sets s JOIN gym_routine_exercises e ON e.id = s.routine_exercise_id"
        " ORDER BY 1, 2"
    )
    exercises = "SELECT * FROM gym_routine_exercises ORDER BY position"
    before = await _run(THROWAWAY_DB, exercises)
    tables = (
        "SELECT count(*) FROM pg_tables"
        " WHERE tablename IN"
        " ('gym_sessions', 'gym_session_exercises', 'gym_sets', 'gym_routine_sets')"
    )
    kind = "SELECT count(*) FROM pg_type WHERE typname = 'gym_set_kind'"

    async def state() -> tuple[int, int, str]:
        rows = [await _run(THROWAWAY_DB, q) for q in (
            tables, kind, "SELECT name FROM gym_routines"
        )]
        return tuple(r[0][0] for r in rows)  # type: ignore[return-value]

    # As many as it had, alike, and the last ones to failure.
    converted = [
        (0, 0, "working", 8, 12, 7938, False), (0, 1, "working", 8, 12, 7938, False),
        (0, 2, "working", 8, 12, 7938, True), (0, 3, "working", 8, 12, 7938, True),
        (1, 0, "working", None, None, None, False),
    ]
    for _ in range(2):
        _alembic("upgrade", AFTER)
        assert await state() == (4, 1, "Pierna")
        assert [tuple(row) for row in await _run(THROWAWAY_DB, planned)] == converted
        assert await _run(THROWAWAY_DB, exercises) == before
        _alembic("downgrade", BEFORE)
        assert await state() == (0, 0, "Pierna")
        assert await _run(THROWAWAY_DB, exercises) == before


def test_there_is_a_single_head() -> None:
    assert len(_alembic("heads").split("\n")[:-1]) == 1
