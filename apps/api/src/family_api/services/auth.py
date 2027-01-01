from datetime import UTC, date, datetime, timedelta
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.config import get_settings
from family_api.db.models.user import NO_PASSWORD, PasswordResetToken, RefreshToken, User
from family_api.errors import (
    EmailTakenError,
    IncorrectPasswordError,
    InvalidCredentialsError,
    InviteRequiredError,
    PhotoNotAnImageError,
    PhotoTooLargeError,
    TokenExpiredError,
    TokenReusedError,
)
from family_api.ids import new_id
from family_api.photos import is_photo
from family_api.schemas.auth import TokenPair
from family_api.security.passwords import hash_password, verify_password
from family_api.security.tokens import (
    create_access_token,
    generate_refresh_token,
    hash_refresh_token,
)
from family_api.services.invites import lock_valid_invite, redeem_invite

# Client-side resize targets ~128px JPEG data URLs, well under this. The cap
# only guards against a stray huge payload bloating the users table.
MAX_PHOTO_URL_LENGTH = 250_000


async def _issue_pair(session: AsyncSession, user_id: UUID, session_id: UUID) -> TokenPair:
    raw, hashed = generate_refresh_token()
    session.add(
        RefreshToken(
            id=new_id(),
            user_id=user_id,
            session_id=session_id,
            token_hash=hashed,
            expires_at=datetime.now(UTC)
            + timedelta(days=get_settings().refresh_token_ttl_days),
        )
    )
    await session.flush()
    return TokenPair(access_token=create_access_token(user_id), refresh_token=raw)


async def register_user(
    session: AsyncSession,
    email: str,
    password: str,
    display_name: str,
    invite_code: str | None = None,
) -> tuple[User, TokenPair]:
    # Settled before the email is looked up, so that without a good code the
    # answer never depends on whether the account exists.
    if invite_code is not None:
        await lock_valid_invite(session, invite_code)
    elif not get_settings().registration_open:
        raise InviteRequiredError
    existing = await session.scalar(select(User).where(User.email == email))
    if existing is not None:
        raise EmailTakenError
    user = User(
        id=new_id(),
        email=email,
        password_hash=hash_password(password),
        display_name=display_name,
    )
    session.add(user)
    await session.flush()
    if invite_code is not None:
        await redeem_invite(session, user, invite_code)
    return user, await _issue_pair(session, user.id, new_id())


async def login(session: AsyncSession, email: str, password: str) -> TokenPair:
    user = await session.scalar(select(User).where(User.email == email))
    if user is None or not verify_password(password, user.password_hash):
        # Identical for unknown email and wrong password (H-08).
        raise InvalidCredentialsError
    # Locked only now, so wrong guesses never hold the owner's row. A password
    # change that finished meanwhile closed every session: do not open another.
    checked_hash = user.password_hash
    user = await lock_user(session, user.id)
    if user.password_hash != checked_hash:
        raise InvalidCredentialsError
    return await _issue_pair(session, user.id, new_id())


async def lock_user(session: AsyncSession, user_id: UUID) -> User:
    """The user as it is now, held until the transaction ends."""
    result = await session.scalars(
        select(User)
        .where(User.id == user_id)
        .with_for_update(key_share=True)
        .execution_options(populate_existing=True)
    )
    user = result.one_or_none()
    if user is None or user.password_hash == NO_PASSWORD:
        raise TokenExpiredError
    return user


async def _lock_token(session: AsyncSession, raw_token: str) -> RefreshToken | None:
    """The token, read once nothing else can change its owner's sessions.

    Renewing and closing a session both write several rows. Taking the owner's
    row first makes them wait for each other, so a renewal cannot add a token
    to a session that is being closed.
    """
    hashed = hash_refresh_token(raw_token)
    user_id = await session.scalar(
        select(RefreshToken.user_id).where(RefreshToken.token_hash == hashed)
    )
    if user_id is None:
        return None
    await session.execute(select(User.id).where(User.id == user_id).with_for_update(key_share=True))
    token: RefreshToken | None = await session.scalar(
        select(RefreshToken)
        .where(RefreshToken.token_hash == hashed)
        .execution_options(populate_existing=True)
    )
    return token


async def _is_open(session: AsyncSession, token: RefreshToken) -> bool:
    """Whether the token's session still has one that was neither rotated nor revoked."""
    if token.session_id is None:
        return False
    current = await session.scalar(
        select(RefreshToken.id)
        .where(
            RefreshToken.user_id == token.user_id,
            RefreshToken.session_id == token.session_id,
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > datetime.now(UTC),
        )
        .limit(1)
    )
    return current is not None


async def _close_session(session: AsyncSession, token: RefreshToken) -> None:
    """Revoke the token and every other one of its session."""
    same_session = (
        RefreshToken.id == token.id
        if token.session_id is None
        else RefreshToken.session_id == token.session_id
    )
    await session.execute(
        update(RefreshToken)
        .where(
            RefreshToken.user_id == token.user_id,
            same_session,
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=datetime.now(UTC))
    )


async def rotate_refresh(session: AsyncSession, raw_token: str) -> TokenPair:
    token = await _lock_token(session, raw_token)
    if token is None:
        raise TokenExpiredError
    now = datetime.now(UTC)

    if token.rotated_at is not None:
        if not await _is_open(session, token):
            raise TokenExpiredError
        grace = timedelta(seconds=get_settings().refresh_token_grace_seconds)
        if now - token.rotated_at > grace:
            await _close_session(session, token)
            # Raising ends the request, so the closure is committed here.
            await session.commit()
            raise TokenReusedError
    elif token.revoked_at is not None or token.expires_at <= now:
        raise TokenExpiredError
    else:
        token.revoked_at = token.rotated_at = now

    if token.session_id is None:
        token.session_id = new_id()
    return await _issue_pair(session, token.user_id, token.session_id)


async def change_password(
    session: AsyncSession, user: User, current_password: str, new_password: str
) -> None:
    # Locked before checking: a reset that just finished has made the password
    # this request was loaded with an old one.
    user = await lock_user(session, user.id)
    if not verify_password(current_password, user.password_hash):
        raise IncorrectPasswordError
    await replace_password(session, user, new_password)


async def replace_password(session: AsyncSession, user: User, new_password: str) -> None:
    """Set the password and cancel every session and pending reset link.

    The caller holds `lock_user`, the row `_lock_token` waits for: a renewal in
    flight has finished, and its new token is revoked here too.
    """
    now = datetime.now(UTC)
    user.password_hash = hash_password(new_password)
    await session.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    await session.execute(
        update(PasswordResetToken)
        .where(PasswordResetToken.user_id == user.id, PasswordResetToken.used_at.is_(None))
        .values(used_at=now)
    )


async def update_profile(
    user: User,
    *,
    display_name: str | None,
    photo_url: str | None,
    birth_date: date | None,
) -> None:
    if photo_url is not None and len(photo_url) > MAX_PHOTO_URL_LENGTH:
        raise PhotoTooLargeError
    if photo_url is not None and not is_photo(photo_url):
        raise PhotoNotAnImageError
    if display_name is not None:
        user.display_name = display_name
    if photo_url is not None:
        user.photo_url = photo_url
    if birth_date is not None:
        user.birth_date = birth_date


async def revoke_refresh(session: AsyncSession, raw_token: str) -> None:
    token = await _lock_token(session, raw_token)
    if token is not None:
        await _close_session(session, token)
