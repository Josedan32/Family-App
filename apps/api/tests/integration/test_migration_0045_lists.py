"""Migration 0045 goes up, down and up again, and leaves what was there."""

import pytest

from . import test_migration_0038_gym_sessions as throwaway

DATABASE = "family_migration_0045"
BEFORE = "0044_one_current_household"
AFTER = "0045_lists"


@pytest.mark.asyncio
async def test_up_down_and_up_again(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(throwaway, "THROWAWAY_DB", DATABASE)
    drop = f"DROP DATABASE IF EXISTS {DATABASE} WITH (FORCE)"
    await throwaway._run("postgres", drop, f"CREATE DATABASE {DATABASE}")
    try:
        throwaway._alembic("upgrade", BEFORE)
        await throwaway._run(
            DATABASE,
            "INSERT INTO users (id, email, password_hash, display_name)"
            " VALUES (gen_random_uuid(), 'before@example.com', 'x', 'Before')",
        )

        async def state() -> tuple[int, ...]:
            [row] = await throwaway._run(
                DATABASE,
                "SELECT (SELECT count(*) FROM pg_tables"
                " WHERE tablename IN ('lists', 'list_items')),"
                " (SELECT count(*) FROM pg_type WHERE typname IN"
                " ('list_kind', 'list_item_status', 'list_item_priority')),"
                " (SELECT count(*) FROM users)",
            )
            return tuple(row)

        for _ in range(2):
            throwaway._alembic("upgrade", AFTER)
            assert await state() == (2, 3, 1)
            throwaway._alembic("downgrade", BEFORE)
            assert await state() == (0, 0, 1)
    finally:
        await throwaway._run("postgres", drop)
