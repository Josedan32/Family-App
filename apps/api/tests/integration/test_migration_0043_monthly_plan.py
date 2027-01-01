"""Migration 0043 goes up, down and up again, and changes no movement."""

import pytest

from . import test_migration_0038_gym_sessions as throwaway

DATABASE = "family_migration_0043"
BEFORE = "0042_modules_and_welcome"
AFTER = "0043_monthly_plan"
TABLES = ("plan_sections", "plan_lines", "subcategories")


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
            " amount_minor, occurred_on)"
            " SELECT gen_random_uuid(), m.household_id, m.id, 'expense', c.id, 900000,"
            " '2026-10-31' FROM household_members m, categories c",
        )

        async def movements() -> list[tuple[object, ...]]:
            rows = await throwaway._run(
                DATABASE,
                "SELECT id, category_id, amount_minor, occurred_on, updated_at FROM transactions",
            )
            return [tuple(row) for row in rows]

        async def tables() -> int:
            names = ", ".join(f"'{name}'" for name in TABLES)
            [row] = await throwaway._run(
                DATABASE, f"SELECT count(*) FROM pg_tables WHERE tablename IN ({names})"
            )
            return int(row[0])

        before = await movements()
        assert len(before) == 1
        for _ in range(2):
            throwaway._alembic("upgrade", AFTER)
            assert await tables() == len(TABLES)
            assert await movements() == before
            [row] = await throwaway._run(
                DATABASE,
                "SELECT count(*) FROM transactions"
                " WHERE num_nonnulls(plan_line_id, plan_month, subcategory_id) > 0",
            )
            assert row[0] == 0
            throwaway._alembic("downgrade", BEFORE)
            assert await tables() == 0
            assert await movements() == before
    finally:
        await throwaway._run("postgres", drop)
