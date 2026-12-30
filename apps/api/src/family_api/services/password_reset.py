"""Recovering a forgotten password through a link sent by email."""

import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from family_api.config import get_settings
from family_api.db.models.user import PasswordResetToken, User
from family_api.errors import ResetLinkInvalidError
from family_api.ids import new_id
from family_api.security.tokens import generate_refresh_token, hash_refresh_token
from family_api.services.auth import lock_user, replace_password
from family_api.services.email import EmailMessage, EmailSender, password_reset_email

logger = logging.getLogger(__name__)

MAX_LINKS_PER_HOUR = 3
MAX_LINKS_PER_DAY = 5


async def send_reset_link(
    factory: async_sessionmaker[AsyncSession], sender: EmailSender, email: str
) -> None:
    """Runs after the answer has left, so nothing here can reveal an account."""
    try:
        async with factory() as session:
            message = await _create_link(session, email)
            await session.commit()
    except Exception as error:
        # The type only: a database error quotes its parameters, email included.
        logger.error("Password reset link not created: %s", type(error).__name__)
        return
    if message is not None:
        await sender.send(message)


async def _create_link(session: AsyncSession, email: str) -> EmailMessage | None:
    """The email to send, or `None` for an unknown account or one past its limit."""
    # Locked, so simultaneous requests count each other's links.
    user = await session.scalar(
        select(User).where(User.email == email).with_for_update(key_share=True)
    )
    if user is None:
        return None

    now = datetime.now(UTC)
    in_last_hour = PasswordResetToken.created_at > now - timedelta(hours=1)
    counts = await session.execute(
        select(func.count().filter(in_last_hour), func.count()).where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.created_at > now - timedelta(days=1),
        )
    )
    last_hour, last_day = counts.one()
    if last_hour >= MAX_LINKS_PER_HOUR or last_day >= MAX_LINKS_PER_DAY:
        return None

    settings = get_settings()
    raw, hashed = generate_refresh_token()
    link = PasswordResetToken(
        id=new_id(),
        user_id=user.id,
        token_hash=hashed,
        created_at=now,
        expires_at=now + timedelta(minutes=settings.password_reset_ttl_minutes),
    )
    session.add(link)
    return password_reset_email(
        to=user.email,
        token=raw,
        web_base_url=settings.web_base_url,
        ttl_minutes=settings.password_reset_ttl_minutes,
        idempotency_key=f"password-reset/{link.id}",
    )


async def reset_password(session: AsyncSession, raw_token: str, new_password: str) -> User:
    hashed = hash_refresh_token(raw_token)
    user_id = await session.scalar(
        select(PasswordResetToken.user_id).where(PasswordResetToken.token_hash == hashed)
    )
    if user_id is None:
        raise ResetLinkInvalidError
    # The user before the link, the order every password change follows: the
    # other way round, a reset and a change from settings could deadlock.
    user = await lock_user(session, user_id)
    now = datetime.now(UTC)
    spent = await session.scalar(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.token_hash == hashed,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.expires_at > now,
        )
        .values(used_at=now)
        .returning(PasswordResetToken.id)
    )
    if spent is None:
        raise ResetLinkInvalidError
    await replace_password(session, user, new_password)
    return user
