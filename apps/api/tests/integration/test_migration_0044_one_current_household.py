"""Migration 0044 goes up, down and up again, and then allows one current household."""

import pytest
from sqlalchemy.exc import IntegrityError

from . import test_migration_0038_gym_sessions as throwaway

DATABASE = "family_migration_0044"
BEFORE = "0043_monthly_plan"
AFTER = "0044_one_current_household"
JOIN = (
    "INSERT INTO household_members (id, household_id, user_id, role, status)"
    " SELECT gen_random_uuid(), h.id, u.id, 'adult', '{status}'"
    " FROM households h, users u WHERE h.name = '{household}'"
)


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
            *(
                "INSERT INTO households (id, name, created_by)"
                f" SELECT gen_random_uuid(), '{name}', id FROM users"
                for name in ("A", "B", "C")
            ),
            JOIN.format(household="A", status="active"),
        )
        with pytest.raises(IntegrityError):
            await throwaway._run(DATABASE, JOIN.format(household="B", status="inactive"))

        throwaway._alembic("upgrade", AFTER)
        throwaway._alembic("downgrade", BEFORE)
        throwaway._alembic("upgrade", AFTER)

        await throwaway._run(DATABASE, JOIN.format(household="B", status="inactive"))
        with pytest.raises(IntegrityError):
            await throwaway._run(DATABASE, JOIN.format(household="C", status="active"))
    finally:
        await throwaway._run("postgres", drop)
