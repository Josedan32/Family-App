"""Migration 0041 goes up, down and up again without touching a card's figures."""

import pytest

from . import test_migration_0038_gym_sessions as throwaway

DATABASE = "family_migration_0041"
BEFORE = "0040_recurring_rules"
AFTER = "0041_credit_card_face"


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
            "INSERT INTO credit_cards (id, household_id, member_id, nickname, bank_label,"
            " credit_limit_minor, interest_rate_monthly_pct, minimum_payment_pct,"
            " statement_cutoff_day, payment_due_days)"
            " SELECT gen_random_uuid(), household_id, id, 'Nu', 'Nu', 5000000, 2, 5, 15, 15"
            " FROM household_members",
        )
        figures = "SELECT id, credit_limit_minor, updated_at FROM credit_cards"
        [before] = await throwaway._run(DATABASE, figures)
        for _ in range(2):
            throwaway._alembic("upgrade", AFTER)
            [face] = await throwaway._run(
                DATABASE, "SELECT network, last_four, expires FROM credit_cards"
            )
            assert tuple(face) == (None, None, None)
            throwaway._alembic("downgrade", BEFORE)
            [after] = await throwaway._run(DATABASE, figures)
            assert tuple(after) == tuple(before)
    finally:
        await throwaway._run("postgres", drop)
