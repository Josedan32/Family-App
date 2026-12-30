"""Password recovery with one database session per request, as in production.

Email goes to a fake sender. The background work of a request has finished by
the time the test client returns, so its effects can be read straight away.
"""

import asyncio
import logging
import re
from collections.abc import AsyncIterator, Coroutine
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from family_api.config import get_settings
from family_api.db.models.user import PasswordResetToken, RefreshToken, User
from family_api.db.session import (
    engine_for,
    get_session,
    get_session_factory,
    session_factory_for,
)
from family_api.errors import IncorrectPasswordError
from family_api.ids import new_id
from family_api.main import create_app
from family_api.security.passwords import hash_password
from family_api.security.tokens import hash_refresh_token
from family_api.services import auth as auth_service
from family_api.services.email import FakeSender, ResendSender, get_email_sender

EMAIL = "recovery@example.com"
UNKNOWN = "nobody-recovery@example.com"
PASSWORD = "correct-horse-battery"
NEW_PASSWORD = "another-long-password"
WEB = "https://app.example.com"

FORGOT = "/api/v1/auth/forgot-password"
RESET = "/api/v1/auth/reset-password"

Factory = async_sessionmaker[AsyncSession]

LOCK_ACCOUNT = select(User.id).where(User.email == EMAIL).with_for_update(key_share=True)
WAITING = text(
    "SELECT count(*) FROM pg_stat_activity"
    " WHERE datname = current_database() AND wait_event_type = 'Lock'"
)


@pytest.fixture(autouse=True)
def _web_base_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "web_base_url", WEB)


@pytest_asyncio.fixture
async def factory() -> AsyncIterator[Factory]:
    engine = engine_for(get_settings().test_database_url)
    factory = session_factory_for(engine)
    async with factory() as session:
        await session.execute(delete(User).where(User.email == EMAIL))
        session.add(
            User(
                id=new_id(), email=EMAIL,
                password_hash=hash_password(PASSWORD), display_name="Recovery",
            )
        )
        await session.commit()
    yield factory
    async with factory() as session:
        await session.execute(delete(User).where(User.email == EMAIL))
        await session.commit()
    await engine.dispose()


@pytest.fixture
def sender() -> FakeSender:
    return FakeSender()


@pytest.fixture
def app(factory: Factory, sender: FakeSender) -> FastAPI:
    async def own_session() -> AsyncIterator[AsyncSession]:
        async with factory() as session:
            yield session

    app = create_app()
    app.dependency_overrides[get_session] = own_session
    app.dependency_overrides[get_session_factory] = lambda: factory
    app.dependency_overrides[get_email_sender] = lambda: sender
    return app


@pytest_asyncio.fixture
async def api(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


async def _forgot(api: AsyncClient, email: str = EMAIL) -> Response:
    return await api.post(FORGOT, json={"email": email})


async def _reset(api: AsyncClient, token: str, password: str = NEW_PASSWORD) -> Response:
    return await api.post(RESET, json={"token": token, "new_password": password})


async def _login(api: AsyncClient, password: str = PASSWORD) -> Response:
    return await api.post("/api/v1/auth/login", json={"email": EMAIL, "password": password})


async def _change(api: AsyncClient, access_token: str) -> Response:
    return await api.post(
        "/api/v1/auth/change-password",
        json={"current_password": PASSWORD, "new_password": NEW_PASSWORD},
        headers={"Authorization": f"Bearer {access_token}"},
    )


def _token(sender: FakeSender, index: int = -1) -> str:
    match = re.search(rf"{re.escape(WEB)}/restablecer#token=([\w-]+)", sender.sent[index].text)
    assert match is not None
    return match.group(1)


async def _link(api: AsyncClient, sender: FakeSender) -> str:
    assert (await _forgot(api)).status_code == 202
    return _token(sender)


async def _age_links(factory: Factory, by: timedelta) -> None:
    async with factory() as session:
        await session.execute(
            update(PasswordResetToken).values(
                created_at=PasswordResetToken.created_at - by,
                expires_at=PasswordResetToken.expires_at - by,
            )
        )
        await session.commit()


async def _links(factory: Factory) -> int:
    async with factory() as session:
        return await session.scalar(select(func.count()).select_from(PasswordResetToken)) or 0


async def _open_sessions(factory: Factory) -> int:
    async with factory() as session:
        return await session.scalar(
            select(func.count())
            .select_from(RefreshToken)
            .join(User, User.id == RefreshToken.user_id)
            .where(User.email == EMAIL, RefreshToken.revoked_at.is_(None))
        ) or 0


async def _together(factory: Factory, *requests: Coroutine[Any, Any, Response]) -> list[Response]:
    """Run the requests from the same instant: all of them queued on the account.

    Left alone, one usually finishes before the next begins, and a missing
    lock goes unnoticed.
    """
    async with factory() as holder:
        await holder.execute(LOCK_ACCOUNT)
        tasks = [asyncio.create_task(request) for request in requests]
        await _until_waiting(factory, len(tasks))
        await holder.commit()
    return list(await asyncio.gather(*tasks))


async def _until_waiting(factory: Factory, count: int) -> None:
    """Until `count` connections wait for a lock, or a second goes by."""
    async with factory() as session:
        for _ in range(50):
            if (await session.scalar(WAITING) or 0) >= count:
                return
            await asyncio.sleep(0.02)


def _assert_dead_link(response: Response) -> None:
    assert (response.status_code, response.json()["type"]) == (400, "reset_link_invalid")


# --- Asking for the link ----------------------------------------------------


async def test_a_known_and_an_unknown_email_get_the_same_answer(
    api: AsyncClient, sender: FakeSender
) -> None:
    known, unknown = await _forgot(api), await _forgot(api, UNKNOWN)

    assert known.status_code == unknown.status_code == 202
    assert known.content == unknown.content
    assert known.headers.raw == unknown.headers.raw
    assert [m.to for m in sender.sent] == [EMAIL]


@pytest.mark.parametrize("email", [EMAIL, UNKNOWN])
async def test_the_answer_leaves_before_the_database_is_touched(
    app: FastAPI, factory: Factory, email: str
) -> None:
    events: list[str] = []

    def recording_factory() -> AsyncSession:
        events.append("database")
        return factory()

    async def forbidden_session() -> AsyncIterator[AsyncSession]:
        events.append("request session")
        yield factory()

    app.dependency_overrides[get_session_factory] = lambda: recording_factory
    app.dependency_overrides[get_session] = forbidden_session

    async def observed(scope: Any, receive: Any, send: Any) -> None:
        async def record(message: Any) -> None:
            events.append(message["type"])
            await send(message)

        await app(scope, receive, record)

    async with AsyncClient(transport=ASGITransport(app=observed), base_url="http://test") as c:
        assert (await _forgot(c, email)).status_code == 202

    assert events == ["http.response.start", "http.response.body", "database"]


@pytest.mark.parametrize("email", [EMAIL, UNKNOWN, "not an email"])
async def test_without_email_variables_everyone_gets_the_same_503(
    api: AsyncClient, app: FastAPI, factory: Factory, email: str
) -> None:
    app.dependency_overrides[get_email_sender] = lambda: None

    response = await _forgot(api, email)

    assert (response.status_code, response.json()["type"]) == (503, "email_unavailable")
    assert await _links(factory) == 0


async def test_only_the_hash_of_the_token_is_stored(
    api: AsyncClient, sender: FakeSender, factory: Factory
) -> None:
    token = await _link(api, sender)
    assert len(token) == 64
    async with factory() as session:
        row = await session.scalar(select(PasswordResetToken))
    assert row is not None
    assert row.token_hash == hash_refresh_token(token)
    assert row.expires_at - row.created_at == timedelta(minutes=30)
    assert row.used_at is None


async def test_the_link_ignores_the_host_header(api: AsyncClient, sender: FakeSender) -> None:
    await api.post(FORGOT, json={"email": EMAIL}, headers={"Host": "evil.example.net"})
    assert "evil" not in sender.sent[0].text + sender.sent[0].html
    assert _token(sender)


async def test_the_fourth_link_in_an_hour_is_not_sent(
    api: AsyncClient, sender: FakeSender, factory: Factory
) -> None:
    responses = [await _forgot(api) for _ in range(4)]

    assert [r.status_code for r in responses] == [202] * 4
    assert len(sender.sent) == await _links(factory) == 3

    await _age_links(factory, timedelta(minutes=61))
    await _forgot(api)
    assert len(sender.sent) == 4


async def test_the_sixth_link_in_a_day_is_not_sent(
    api: AsyncClient, sender: FakeSender, factory: Factory
) -> None:
    for _ in range(5):
        await _forgot(api)
        await _age_links(factory, timedelta(hours=2))
    assert len(sender.sent) == 5

    assert (await _forgot(api)).status_code == 202
    assert len(sender.sent) == 5

    await _age_links(factory, timedelta(hours=15))
    await _forgot(api)
    assert len(sender.sent) == 6


async def test_simultaneous_requests_do_not_pass_the_limit(
    api: AsyncClient, sender: FakeSender, factory: Factory
) -> None:
    responses = await _together(factory, *(_forgot(api) for _ in range(8)))
    assert {r.status_code for r in responses} == {202}
    assert len(sender.sent) == 3


async def test_a_request_counts_the_links_of_one_still_unfinished(
    api: AsyncClient, sender: FakeSender, factory: Factory
) -> None:
    now = datetime.now(UTC)
    async with factory() as other:
        user_id = (await other.scalars(LOCK_ACCOUNT)).one()
        other.add_all(
            PasswordResetToken(
                id=new_id(), user_id=user_id, token_hash=f"unfinished-{i}",
                created_at=now, expires_at=now + timedelta(minutes=30),
            )
            for i in range(3)
        )
        await other.flush()
        request = asyncio.create_task(_forgot(api))
        await _until_waiting(factory, 1)
        await other.commit()

    assert (await request).status_code == 202
    assert not sender.sent


# --- Using the link ---------------------------------------------------------


async def test_the_link_changes_the_password_once(api: AsyncClient, sender: FakeSender) -> None:
    token = await _link(api, sender)

    assert (await _reset(api, token)).status_code == 204
    assert (await _login(api)).status_code == 401
    assert (await _login(api, NEW_PASSWORD)).status_code == 200

    _assert_dead_link(await _reset(api, token, "a-third-long-password"))
    assert (await _login(api, NEW_PASSWORD)).status_code == 200


async def test_expired_used_and_invented_links_are_told_apart_by_nothing(
    api: AsyncClient, sender: FakeSender, factory: Factory
) -> None:
    expired = await _link(api, sender)
    await _age_links(factory, timedelta(minutes=31))
    used = await _link(api, sender)
    answers = [await _reset(api, expired)]
    assert (await _login(api)).status_code == 200
    await _reset(api, used)
    answers += [await _reset(api, used), await _reset(api, "invented")]

    for answer in answers:
        _assert_dead_link(answer)
    assert len({a.content for a in answers}) == 1


async def test_a_link_still_works_at_29_minutes(
    api: AsyncClient, sender: FakeSender, factory: Factory
) -> None:
    token = await _link(api, sender)
    await _age_links(factory, timedelta(minutes=29))
    assert (await _reset(api, token)).status_code == 204


@pytest.mark.parametrize("length", [11, 129])
async def test_a_password_of_the_wrong_length_does_not_spend_the_link(
    api: AsyncClient, sender: FakeSender, length: int
) -> None:
    token = await _link(api, sender)
    assert (await _reset(api, token, "x" * length)).status_code == 422
    assert (await _reset(api, token)).status_code == 204


@pytest.mark.parametrize("attempt", range(5))
async def test_two_simultaneous_changes_with_one_link(
    api: AsyncClient, sender: FakeSender, factory: Factory, attempt: int
) -> None:
    token = await _link(api, sender)
    passwords = ["first-long-password", "second-long-password"]

    responses = await _together(factory, *(_reset(api, token, p) for p in passwords))

    assert sorted(r.status_code for r in responses) == [204, 400]
    for password, response in zip(passwords, responses, strict=True):
        expected = 200 if response.status_code == 204 else 401
        assert (await _login(api, password)).status_code == expected


@pytest.mark.parametrize("attempt", range(5))
async def test_two_links_of_one_account_used_at_once_change_it_once(
    api: AsyncClient, sender: FakeSender, factory: Factory, attempt: int
) -> None:
    tokens = [await _link(api, sender), await _link(api, sender)]
    responses = await _together(factory, *(_reset(api, t) for t in tokens))
    assert sorted(r.status_code for r in responses) == [204, 400]


async def test_no_earlier_session_renews_after_a_reset_even_within_grace(
    api: AsyncClient, sender: FakeSender
) -> None:
    first = (await _login(api)).json()["refresh_token"]
    other_device = (await _login(api)).json()["refresh_token"]
    rotated = await api.post("/api/v1/auth/refresh", json={"refresh_token": first})
    second = rotated.json()["refresh_token"]

    assert (await _reset(api, await _link(api, sender))).status_code == 204

    for token in (first, second, other_device):
        response = await api.post("/api/v1/auth/refresh", json={"refresh_token": token})
        assert response.status_code == 401


@pytest.mark.parametrize("attempt", range(5))
async def test_a_renewal_racing_a_reset_leaves_no_session_open(
    api: AsyncClient, sender: FakeSender, factory: Factory, attempt: int
) -> None:
    refresh = {"refresh_token": (await _login(api)).json()["refresh_token"]}
    token = await _link(api, sender)

    results = await _together(
        factory,
        *(api.post("/api/v1/auth/refresh", json=refresh) for _ in range(3)),
        _reset(api, token),
        *(api.post("/api/v1/auth/refresh", json=refresh) for _ in range(3)),
    )

    assert results[3].status_code == 204
    assert await _open_sessions(factory) == 0


async def test_a_reset_cancels_the_other_links(api: AsyncClient, sender: FakeSender) -> None:
    older, newer = await _link(api, sender), await _link(api, sender)
    assert (await _reset(api, newer)).status_code == 204
    _assert_dead_link(await _reset(api, older))


async def test_changing_the_password_in_settings_cancels_the_links(
    api: AsyncClient, sender: FakeSender
) -> None:
    token = await _link(api, sender)
    access = (await _login(api)).json()["access_token"]
    assert (await _change(api, access)).status_code == 204
    _assert_dead_link(await _reset(api, token, "a-third-long-password"))


async def test_a_change_with_the_old_password_loses_to_a_finished_reset(
    api: AsyncClient, sender: FakeSender, factory: Factory
) -> None:
    """The settings form read the account before the reset, and saves after it."""
    token = await _link(api, sender)
    async with factory() as session:
        stale = await session.scalar(select(User).where(User.email == EMAIL))
        assert stale is not None
        assert (await _reset(api, token)).status_code == 204
        with pytest.raises(IncorrectPasswordError):
            await auth_service.change_password(session, stale, PASSWORD, "intruder-password")


@pytest.mark.parametrize("attempt", range(5))
async def test_a_reset_and_a_change_at_once_do_not_deadlock(
    api: AsyncClient, sender: FakeSender, factory: Factory, attempt: int
) -> None:
    access = (await _login(api)).json()["access_token"]
    token = await _link(api, sender)
    reset, change = await _together(
        factory, _reset(api, token, "a-third-long-password"), _change(api, access)
    )
    assert (reset.status_code, change.status_code) in {(204, 400), (400, 204)}


async def test_a_login_with_the_old_password_loses_to_an_unfinished_change(
    api: AsyncClient, factory: Factory
) -> None:
    """The login checked the password before the change was saved."""
    async with factory() as other:
        user_id = (await other.scalars(LOCK_ACCOUNT)).one()
        user = await auth_service.lock_user(other, user_id)
        await auth_service.replace_password(other, user, NEW_PASSWORD)
        await other.flush()
        login = asyncio.create_task(_login(api))
        await _until_waiting(factory, 1)
        await other.commit()

    assert (await login).status_code == 401
    assert await _open_sessions(factory) == 0
    assert (await _login(api, NEW_PASSWORD)).status_code == 200


async def test_logins_at_once_with_the_current_password_all_enter(
    api: AsyncClient, factory: Factory
) -> None:
    responses = await _together(factory, *(_login(api) for _ in range(3)))
    assert [r.status_code for r in responses] == [200, 200, 200]
    assert await _open_sessions(factory) == 3


async def test_a_wrong_password_never_waits_for_the_account(
    api: AsyncClient, factory: Factory
) -> None:
    """Otherwise anyone could queue guesses in front of its owner."""
    async with factory() as holder:
        await holder.execute(LOCK_ACCOUNT)
        response = await asyncio.wait_for(_login(api, "not-the-password"), timeout=5)
    assert response.status_code == 401


# --- The notice -------------------------------------------------------------


async def test_both_ways_of_changing_the_password_send_a_notice(
    api: AsyncClient, sender: FakeSender
) -> None:
    access = (await _login(api)).json()["access_token"]
    await _change(api, access)
    assert [(m.to, m.subject) for m in sender.sent] == [(EMAIL, "Tu contraseña cambió")]

    await _reset(api, await _link(api, sender))
    assert sender.sent[-1].subject == "Tu contraseña cambió"
    assert len({m.idempotency_key for m in sender.sent}) == len(sender.sent)


async def test_the_change_stands_when_the_notice_cannot_be_sent(
    api: AsyncClient, app: FastAPI, sender: FakeSender
) -> None:
    token = await _link(api, sender)
    broken = ResendSender(
        "key", "hola@example.com",
        transport=httpx.MockTransport(lambda _: httpx.Response(500)),
    )
    app.dependency_overrides[get_email_sender] = lambda: broken

    assert (await _reset(api, token)).status_code == 204
    assert (await _login(api, NEW_PASSWORD)).status_code == 200


async def test_the_password_can_be_changed_while_email_is_off(
    api: AsyncClient, app: FastAPI, sender: FakeSender
) -> None:
    app.dependency_overrides[get_email_sender] = lambda: None
    access = (await _login(api)).json()["access_token"]
    assert (await _change(api, access)).status_code == 204


# --- Limits and logs --------------------------------------------------------


async def test_each_route_has_its_own_limit_and_signing_in_is_unaffected(
    api: AsyncClient,
) -> None:
    for _ in range(30):
        assert (await _forgot(api, UNKNOWN)).status_code == 202
    assert (await _forgot(api, UNKNOWN)).status_code == 429

    for _ in range(30):
        assert (await _reset(api, "invented")).status_code == 400
    assert (await _reset(api, "invented")).status_code == 429

    assert (await _login(api)).status_code == 200


async def test_neither_the_token_nor_the_email_is_logged(
    api: AsyncClient, sender: FakeSender, caplog: pytest.LogCaptureFixture
) -> None:
    for name in ("family_api", "fastapi", "uvicorn"):
        caplog.set_level(logging.DEBUG, logger=name)
    token = await _link(api, sender)
    await _reset(api, token)
    await _reset(api, token)
    assert token not in caplog.text
    assert EMAIL not in caplog.text


async def test_a_failure_after_answering_is_logged_without_the_email(
    api: AsyncClient, app: FastAPI, caplog: pytest.LogCaptureFixture
) -> None:
    def broken_factory() -> AsyncSession:
        # Database errors quote their parameters, and the email is one.
        raise RuntimeError(f"[parameters: ('{EMAIL}',)]")

    app.dependency_overrides[get_session_factory] = lambda: broken_factory

    assert (await _forgot(api)).status_code == 202
    assert "RuntimeError" in caplog.text
    assert EMAIL not in caplog.text


async def test_deleting_a_user_deletes_their_links(
    api: AsyncClient, sender: FakeSender, factory: Factory
) -> None:
    await _link(api, sender)
    async with factory() as session:
        await session.execute(delete(User).where(User.email == EMAIL))
        await session.commit()
    assert await _links(factory) == 0
