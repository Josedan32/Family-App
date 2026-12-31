"""Migration 0040 goes up, down and up again, and starts nothing by itself."""

import pytest

from . import test_migration_0038_gym_sessions as throwaway

DATABASE = "family_migration_0040"
BEFORE = "0039_travel_places"
AFTER = "0040_recurring_rules"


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
            "INSERT INTO households (id, name, created_by)"
            " SELECT gen_random_uuid(), 'Hogar', id FROM users",
            "INSERT INTO household_members (id, household_id, user_id, role)"
            " SELECT gen_random_uuid(), h.id, u.id, 'admin' FROM households h, users u",
            "INSERT INTO categories (id, household_id, kind, name)"
            " SELECT gen_random_uuid(), id, 'expense', 'Arriendo' FROM households",
            "INSERT INTO transactions (id, household_id, member_id, kind, category_id,"
            " amount_minor, occurred_on, is_recurring, frequency)"
            " SELECT gen_random_uuid(), m.household_id, m.id, 'expense', c.id, 900000,"
            " '2026-10-31', f IS NOT NULL, f::transaction_frequency"
            " FROM household_members m, categories c,"
            " (VALUES ('monthly'), ('biweekly'), ('once'), (NULL)) AS old(f)",
        )

        async def movements() -> list[tuple[object, ...]]:
            rows = await throwaway._run(
                DATABASE,
                "SELECT id, amount_minor, occurred_on, is_recurring, frequency, updated_at"
                " FROM transactions ORDER BY id",
            )
            return [tuple(row) for row in rows]

        async def tables() -> int:
            [row] = await throwaway._run(
                DATABASE, "SELECT count(*) FROM pg_tables WHERE tablename LIKE 'recurring%'"
            )
            return int(row[0])

        before = await movements()
        for _ in range(2):
            throwaway._alembic("upgrade", AFTER)
            assert await tables() == 2
            assert await movements() == before
            [row] = await throwaway._run(
                DATABASE,
                "SELECT (SELECT count(*) FROM recurring_rules),"
                " (SELECT count(*) FROM transactions"
                "  WHERE num_nonnulls(recurring_rule_id, recurring_on) > 0)",
            )
            assert tuple(row) == (0, 0)
            throwaway._alembic("downgrade", BEFORE)
            assert await tables() == 0
            assert await movements() == before
    finally:
        await throwaway._run("postgres", drop)
