"""Waiting until requests that run at once have really met."""

import asyncio

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

_WAITING = text(
    "SELECT count(*) FROM pg_stat_activity"
    " WHERE datname = current_database() AND wait_event_type = 'Lock'"
)


async def until_waiting(factory: async_sessionmaker[AsyncSession], count: int) -> None:
    """Until `count` connections wait for a lock. Fails if they never do: without
    that, the test would pass and prove nothing."""
    async with factory() as session:
        for _ in range(1000):  # up to 20 s: a busy computer needs them
            if (await session.scalar(_WAITING) or 0) >= count:
                return
            # Within one transaction the list of connections stays as first read.
            await session.rollback()
            await asyncio.sleep(0.02)
    pytest.fail(f"{count} connections never waited at the same time")
