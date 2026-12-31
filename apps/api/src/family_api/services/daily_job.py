"""What runs once a day for everyone, started by the web's cron."""

import logging

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from family_api.errors import EmailUnavailableError
from family_api.services import notice_emails, recurring_movements
from family_api.services.email import EmailSender
from family_api.services.notice_emails import RunCounts

logger = logging.getLogger(__name__)


async def run(
    factory: async_sessionmaker[AsyncSession], sender: EmailSender | None
) -> RunCounts:
    # First, so that the notices count today's movements. It needs no email.
    try:
        await recurring_movements.create_all_due(factory)
    except Exception as error:
        logger.error("Recurring movements not created: %s", type(error).__name__)
    if sender is None:
        raise EmailUnavailableError
    return await notice_emails.send_all(factory, sender)
