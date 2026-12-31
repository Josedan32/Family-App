import asyncio

from sqlalchemy import text

from family_api.config import get_settings
from family_api.db.session import engine_for, session_factory_for

from .locks import until_waiting

LOCK = text("SELECT pg_advisory_xact_lock(20251215)")


async def test_a_connection_that_arrives_late_is_seen() -> None:
    engine = engine_for(get_settings().test_database_url)
    factory = session_factory_for(engine)

    async def queue() -> None:
        async with factory() as session:
            await session.execute(LOCK)

    async with factory() as holder:
        await holder.execute(LOCK)
        first = asyncio.create_task(queue())
        await until_waiting(factory, 1)
        both = asyncio.create_task(until_waiting(factory, 2))
        await asyncio.sleep(0.2)
        # Its connection does not exist yet when the wait begins.
        second = asyncio.create_task(queue())
        try:
            await both
        finally:
            await holder.rollback()
            await asyncio.gather(first, second)
    await engine.dispose()
