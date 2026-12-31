"""Only one period is open, also when two requests arrive together.

These tests commit for real, so they use their own engine and clean up.
"""

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import date
from uuid import UUID

import pytest
import pytest_asyncio
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from family_api.config import get_settings
from family_api.db.models.contribution import ContributionPeriod
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.seeded import Category, VisibilitySetting
from family_api.db.models.user import User
from family_api.db.session import engine_for, session_factory_for
from family_api.ids import new_id
from family_api.security.passwords import hash_password
from family_api.services.contributions import (
    PeriodAlreadyOpenError,
    open_period,
    reopen_period,
)
from family_api.services.households import create_household

from .locks import until_waiting

EMAIL = "periods-conc@example.com"
Factory = async_sessionmaker[AsyncSession]
Attempt = Callable[[AsyncSession, HouseholdMember], Awaitable[ContributionPeriod]]


@pytest_asyncio.fixture
async def admin() -> AsyncIterator[tuple[Factory, UUID, UUID]]:
    """Committed household. Yields (factory, household_id, admin member id)."""
    engine = engine_for(get_settings().test_database_url)
    factory = session_factory_for(engine)
    async with factory() as session:
        user = User(
            id=new_id(), email=EMAIL,
            password_hash=hash_password("correct-horse-battery"), display_name="Admin",
        )
        session.add(user)
        await session.flush()
        household, member = await create_household(session, user, "Concurrency")
        await session.commit()
        household_id, member_id = household.id, member.id

    yield factory, household_id, member_id

    async with factory() as session:
        for model in (VisibilitySetting, ContributionPeriod, HouseholdMember, Category):
            await session.execute(delete(model).where(model.household_id == household_id))
        await session.execute(delete(Household).where(Household.id == household_id))
        await session.execute(delete(User).where(User.email == EMAIL))
        await session.commit()
    await engine.dispose()


async def _together(
    factory: Factory, household_id: UUID, member_id: UUID, *attempts: Attempt
) -> list[str]:
    """Runs them at once, all held at the household row until every one arrived."""

    async def run(attempt: Attempt) -> str:
        async with factory() as session:
            member = await session.get(HouseholdMember, member_id)
            assert member is not None
            try:
                await attempt(session, member)
            except PeriodAlreadyOpenError:
                return "rejected"
            await session.commit()
            return "ok"

    async with factory() as holder:
        await holder.execute(
            select(Household.id).where(Household.id == household_id).with_for_update()
        )
        tasks = [asyncio.create_task(run(attempt)) for attempt in attempts]
        try:
            await until_waiting(factory, len(attempts))
        finally:
            await holder.rollback()
            results = await asyncio.gather(*tasks)
    return sorted(results)


async def _open_count(factory: Factory, household_id: UUID) -> int:
    async with factory() as session:
        rows = await session.scalars(
            select(ContributionPeriod.id).where(
                ContributionPeriod.household_id == household_id,
                ContributionPeriod.status == "open",
            )
        )
        return len(rows.all())


@pytest.mark.asyncio
async def test_two_periods_created_at_once_leave_one_open(admin) -> None:
    factory, household_id, member_id = admin

    results = await _together(
        factory, household_id, member_id,
        lambda s, m: open_period(s, m, date(2026, 12, 1), 2_000_000),
        lambda s, m: open_period(s, m, date(2027, 1, 1), 2_000_000),
    )

    assert results == ["ok", "rejected"]
    assert await _open_count(factory, household_id) == 1


@pytest.mark.asyncio
async def test_reopening_and_creating_at_once_leave_one_open(admin) -> None:
    factory, household_id, member_id = admin
    closed_id = new_id()
    async with factory() as session:
        session.add(
            ContributionPeriod(
                id=closed_id, household_id=household_id, period_month=date(2026, 12, 1),
                goal_amount_minor=2_000_000, status="closed",
            )
        )
        await session.commit()

    results = await _together(
        factory, household_id, member_id,
        lambda s, m: reopen_period(s, m, closed_id),
        lambda s, m: open_period(s, m, date(2027, 1, 1), 2_000_000),
    )

    assert results == ["ok", "rejected"]
    assert await _open_count(factory, household_id) == 1
