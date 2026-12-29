"""Session renewal with one database session per request, as in production.

The shared `client` fixture runs every request on a single connection, which
rules out simultaneous requests and reading from another connection.
"""

import asyncio
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from family_api.config import get_settings
from family_api.db.models.user import RefreshToken, User
from family_api.db.session import engine_for, get_session, session_factory_for
from family_api.ids import new_id
from family_api.main import create_app
from family_api.security.passwords import hash_password
from family_api.security.tokens import generate_refresh_token, hash_refresh_token

EMAIL = "renewal@example.com"
PASSWORD = "correct-horse-battery"

Factory = async_sessionmaker[AsyncSession]


@pytest_asyncio.fixture
async def factory() -> AsyncIterator[Factory]:
    engine = engine_for(get_settings().test_database_url)
    factory = session_factory_for(engine)
    async with factory() as session:
        await session.execute(delete(User).where(User.email == EMAIL))
        session.add(
            User(
                id=new_id(), email=EMAIL,
                password_hash=hash_password(PASSWORD), display_name="Renewal",
            )
        )
        await session.commit()
    yield factory
    async with factory() as session:
        await session.execute(delete(User).where(User.email == EMAIL))
        await session.commit()
    await engine.dispose()


@pytest_asyncio.fixture
async def api(factory: Factory) -> AsyncIterator[AsyncClient]:
    async def own_session() -> AsyncIterator[AsyncSession]:
        async with factory() as session:
            yield session

    app = create_app()
    app.dependency_overrides[get_session] = own_session
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


async def _login(api: AsyncClient) -> dict[str, str]:
    response = await api.post("/api/v1/auth/login", json={"email": EMAIL, "password": PASSWORD})
    assert response.status_code == 200
    body: dict[str, str] = response.json()
    return body


async def _renew(api: AsyncClient, token: str) -> Response:
    return await api.post("/api/v1/auth/refresh", json={"refresh_token": token})


async def _rotate(api: AsyncClient, token: str) -> str:
    response = await _renew(api, token)
    assert response.status_code == 200
    renewed: str = response.json()["refresh_token"]
    return renewed


async def _stored(factory: Factory, token: str) -> RefreshToken:
    """Read through a connection of its own: only committed work is visible."""
    async with factory() as session:
        row = await session.scalar(
            select(RefreshToken).where(RefreshToken.token_hash == hash_refresh_token(token))
        )
    assert row is not None
    return row


async def _rotated_ago(factory: Factory, token: str, seconds: int) -> None:
    async with factory() as session:
        await session.execute(
            update(RefreshToken)
            .where(RefreshToken.token_hash == hash_refresh_token(token))
            .values(rotated_at=datetime.now(UTC) - timedelta(seconds=seconds))
        )
        await session.commit()


async def _token_from_before_sessions(
    factory: Factory, *, revoked: bool = False
) -> str:
    raw, hashed = generate_refresh_token()
    now = datetime.now(UTC)
    async with factory() as session:
        user_id: UUID | None = await session.scalar(select(User.id).where(User.email == EMAIL))
        assert user_id is not None
        session.add(
            RefreshToken(
                id=new_id(), user_id=user_id, token_hash=hashed,
                expires_at=now + timedelta(days=30), revoked_at=now if revoked else None,
            )
        )
        await session.commit()
    return raw


@pytest.mark.asyncio
async def test_simultaneous_renewals_with_one_token_all_succeed(api: AsyncClient) -> None:
    token = (await _login(api))["refresh_token"]

    responses = await asyncio.gather(*(_renew(api, token) for _ in range(4)))

    assert [r.status_code for r in responses] == [200] * 4
    for response in responses:
        assert (await _renew(api, response.json()["refresh_token"])).status_code == 200


@pytest.mark.asyncio
async def test_late_reuse_closes_only_that_session(api: AsyncClient, factory: Factory) -> None:
    first = (await _login(api))["refresh_token"]
    other_device = (await _login(api))["refresh_token"]
    second = await _rotate(api, first)
    await _rotated_ago(factory, first, 31)

    reuse = await _renew(api, first)

    assert (reuse.status_code, reuse.json()["type"]) == (401, "token_reused")
    assert (await _stored(factory, second)).revoked_at is not None
    assert (await _renew(api, second)).status_code == 401
    assert (await _renew(api, other_device)).status_code == 200


@pytest.mark.asyncio
async def test_reuse_does_not_extend_the_grace_period(
    api: AsyncClient, factory: Factory
) -> None:
    first = (await _login(api))["refresh_token"]
    second = await _rotate(api, first)
    await _rotated_ago(factory, first, 20)
    rotated_at = (await _stored(factory, first)).rotated_at

    assert (await _renew(api, first)).status_code == 200
    assert (await _stored(factory, first)).rotated_at == rotated_at

    await _rotated_ago(factory, first, 40)
    assert (await _renew(api, first)).status_code == 401
    assert (await _renew(api, second)).status_code == 401


@pytest.mark.asyncio
async def test_no_token_of_a_closed_session_renews_even_within_grace(
    api: AsyncClient,
) -> None:
    first = (await _login(api))["refresh_token"]
    other_device = (await _login(api))["refresh_token"]
    second = await _rotate(api, first)
    sibling = await _rotate(api, first)

    await api.post("/api/v1/auth/logout", json={"refresh_token": second})

    for token in (first, second, sibling):
        response = await _renew(api, token)
        assert (response.status_code, response.json()["type"]) == (401, "token_expired")
    assert (await _renew(api, other_device)).status_code == 200


@pytest.mark.asyncio
async def test_no_earlier_token_renews_after_a_password_change(api: AsyncClient) -> None:
    pair = await _login(api)
    other_device = (await _login(api))["refresh_token"]
    second = await _rotate(api, pair["refresh_token"])

    changed = await api.post(
        "/api/v1/auth/change-password",
        json={"current_password": PASSWORD, "new_password": "another-long-password"},
        headers={"Authorization": f"Bearer {pair['access_token']}"},
    )

    assert changed.status_code == 204
    for token in (pair["refresh_token"], second, other_device):
        assert (await _renew(api, token)).status_code == 401


@pytest.mark.asyncio
@pytest.mark.parametrize("attempt", range(5))
async def test_a_renewal_racing_a_logout_leaves_nothing_alive(
    api: AsyncClient, factory: Factory, attempt: int
) -> None:
    token = (await _login(api))["refresh_token"]
    await asyncio.gather(
        *(_renew(api, token) for _ in range(3)),
        api.post("/api/v1/auth/logout", json={"refresh_token": token}),
        *(_renew(api, token) for _ in range(3)),
    )
    async with factory() as session:
        alive = await session.scalar(
            select(RefreshToken.id)
            .join(User, User.id == RefreshToken.user_id)
            .where(User.email == EMAIL, RefreshToken.revoked_at.is_(None))
        )
    assert alive is None


@pytest.mark.asyncio
async def test_a_token_from_before_sessions_joins_one_when_renewed(
    api: AsyncClient, factory: Factory
) -> None:
    token = await _token_from_before_sessions(factory)
    unrelated = await _token_from_before_sessions(factory)

    renewed = await _rotate(api, token)

    old, new = await _stored(factory, token), await _stored(factory, renewed)
    assert old.session_id is not None
    assert old.session_id == new.session_id
    assert (await _stored(factory, unrelated)).session_id is None

    await api.post("/api/v1/auth/logout", json={"refresh_token": renewed})
    assert (await _renew(api, token)).status_code == 401
    assert (await _renew(api, unrelated)).status_code == 200


@pytest.mark.asyncio
async def test_tokens_without_a_session_are_never_grouped(
    api: AsyncClient, factory: Factory
) -> None:
    revoked = await _token_from_before_sessions(factory, revoked=True)
    leaving = await _token_from_before_sessions(factory)
    staying = await _token_from_before_sessions(factory)

    response = await _renew(api, revoked)
    assert (response.status_code, response.json()["type"]) == (401, "token_expired")

    await api.post("/api/v1/auth/logout", json={"refresh_token": leaving})
    assert (await _renew(api, leaving)).status_code == 401
    assert (await _renew(api, staying)).status_code == 200
