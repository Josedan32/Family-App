"""Registering takes an invitation unless registration is open.

One database session per request, as in production, so a refused registration
is undone the same way it is there.
"""

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import UTC, datetime, timedelta

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from family_api.config import get_settings
from family_api.db.models.household import HouseholdMember, InviteCode
from family_api.db.models.seeded import VisibilitySetting
from family_api.db.models.user import User
from family_api.db.session import engine_for, get_session, session_factory_for
from family_api.main import create_app
from family_api.services import invites

Factory = async_sessionmaker[AsyncSession]
Register = Callable[..., Awaitable[Response]]

TAKEN = "admin-conc@example.com"
NEW = "new@with-invite.example.com"
OTHER = "other@with-invite.example.com"


@pytest.fixture(autouse=True)
def _closed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "registration_open", False)


@pytest_asyncio.fixture
async def factory(seeded_invite) -> AsyncIterator[Factory]:
    engine = engine_for(get_settings().test_database_url)
    factory = session_factory_for(engine)
    yield factory
    async with factory() as session:
        users = select(User.id).where(User.email.in_([NEW, OTHER]))
        members = select(HouseholdMember.id).where(HouseholdMember.user_id.in_(users))
        await session.execute(
            delete(VisibilitySetting).where(VisibilitySetting.member_id.in_(members))
        )
        await session.execute(delete(HouseholdMember).where(HouseholdMember.user_id.in_(users)))
        await session.execute(delete(User).where(User.email.in_([NEW, OTHER])))
        await session.commit()
    await engine.dispose()


@pytest_asyncio.fixture
async def api(factory: Factory) -> AsyncIterator[AsyncClient]:
    async def own_session() -> AsyncIterator[AsyncSession]:
        async with factory() as session:
            yield session

    app = create_app()
    app.dependency_overrides[get_session] = own_session
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.fixture
def register(api: AsyncClient) -> Register:
    async def _register(email: str = NEW, **extra: str | None) -> Response:
        return await api.post(
            "/api/v1/auth/register",
            json={"email": email, "password": "correct-horse-battery", "display_name": "Ana"}
            | extra,
        )

    return _register


async def _accounts(factory: Factory) -> int:
    async with factory() as session:
        count = select(func.count()).select_from(User).where(User.email.in_([NEW, OTHER]))
        return await session.scalar(count) or 0


async def _uses(factory: Factory, code: str) -> int:
    async with factory() as session:
        uses = await session.scalar(select(InviteCode.uses).where(InviteCode.code == code))
        assert uses is not None
        return uses


async def _change_invite(factory: Factory, code: str, **values: object) -> None:
    async with factory() as session:
        await session.execute(update(InviteCode).where(InviteCode.code == code).values(**values))
        await session.commit()


@pytest.mark.parametrize("extra", [{}, {"invite_code": None}, {"invite_code": "  "}])
async def test_closed_and_without_a_code_no_account_is_created(
    register: Register, factory: Factory, extra: dict[str, str | None]
) -> None:
    answers = [await register(email, **extra) for email in (NEW, TAKEN)]
    for response in answers:
        assert response.status_code == 403
        assert response.json()["type"] == "invite_required"
        assert response.json()["title"] == "Necesitas una invitación para crear tu cuenta"
    assert answers[0].json() == answers[1].json()
    assert await _accounts(factory) == 0


@pytest.mark.parametrize("is_open", [False, True])
async def test_a_code_creates_the_account_inside_the_household(
    register: Register,
    api: AsyncClient,
    factory: Factory,
    seeded_invite,
    monkeypatch: pytest.MonkeyPatch,
    is_open: bool,
) -> None:
    monkeypatch.setattr(get_settings(), "registration_open", is_open)
    code, _ = seeded_invite

    response = await register(invite_code=f" {code.lower()} ")

    assert response.status_code == 201
    household = await api.get(
        "/api/v1/households/current",
        headers={"Authorization": f"Bearer {response.json()['access_token']}"},
    )
    assert household.json()["name"] == "Concurrency"
    assert household.json()["my_role"] == "adult"
    assert await _uses(factory, code) == 1


@pytest.mark.parametrize(
    ("values", "slug"),
    [
        ({"expires_at": datetime.now(UTC) - timedelta(days=1)}, "invite_expired"),
        ({"revoked_at": datetime.now(UTC)}, "invite_revoked"),
        ({"uses": 1}, "invite_exhausted"),
        ({}, "invite_not_found"),
    ],
)
async def test_a_bad_code_creates_nothing_and_says_nothing_about_the_email(
    register: Register,
    factory: Factory,
    seeded_invite,
    values: dict[str, object],
    slug: str,
) -> None:
    code, _ = seeded_invite
    if values:
        await _change_invite(factory, code, **values)
    else:
        code = "ZZZZZZZZ"

    new, taken = [await register(email, invite_code=code) for email in (NEW, TAKEN)]

    assert new.status_code == taken.status_code == 400
    assert new.json()["type"] == slug
    assert new.content == taken.content
    assert await _accounts(factory) == 0


async def test_a_code_of_another_length_does_not_exist(register: Register) -> None:
    response = await register(invite_code="ABC")
    assert response.status_code == 400
    assert response.json()["type"] == "invite_not_found"


async def test_a_taken_email_does_not_spend_the_code(
    register: Register, factory: Factory, seeded_invite
) -> None:
    code, _ = seeded_invite
    assert (await register(TAKEN, invite_code=code)).status_code == 409
    assert await _uses(factory, code) == 0


async def test_a_failure_while_joining_leaves_no_account_and_the_code_unspent(
    register: Register, factory: Factory, seeded_invite, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def fail(*_: object) -> None:
        raise RuntimeError("injected")

    monkeypatch.setattr(invites, "deal_in", fail)
    code, _ = seeded_invite
    assert (await register(invite_code=code)).status_code == 500
    assert await _accounts(factory) == 0
    assert await _uses(factory, code) == 0


async def test_two_registrations_at_once_with_a_single_use_code(
    register: Register, factory: Factory, seeded_invite
) -> None:
    """INV-D-05 for whoever has no account yet."""
    code, _ = seeded_invite
    responses = await asyncio.gather(
        register(NEW, invite_code=code), register(OTHER, invite_code=code)
    )
    assert sorted(r.status_code for r in responses) == [201, 400]
    refused = next(r for r in responses if r.status_code == 400)
    assert refused.json()["type"] == "invite_exhausted"
    assert await _accounts(factory) == 1
    assert await _uses(factory, code) == 1
