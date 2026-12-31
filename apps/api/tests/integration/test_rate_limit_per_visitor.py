"""Attempts count per visitor when the web says who is asking (H-09)."""

import pytest
from httpx import AsyncClient, Response

from family_api.config import get_settings
from family_api.services.email import FakeSender, get_email_sender

SECRET = "shared-between-web-and-api"
PASSWORD = "correct-horse-battery"
ANA, LUIS = "203.0.113.7", "198.51.100.4"


@pytest.fixture(autouse=True)
def _settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "web_proxy_secret", SECRET)
    monkeypatch.setattr(get_settings(), "rate_limit_auth_per_minute", 10)
    monkeypatch.setattr(get_settings(), "rate_limit_invite_per_hour", 20)


def _from(ip: str, secret: str | None = SECRET) -> dict[str, str]:
    return {"X-Client-IP": ip} | ({"X-Proxy-Secret": secret} if secret is not None else {})


async def _login(client: AsyncClient, headers: dict[str, str], password: str = "nope") -> Response:
    return await client.post(
        "/api/v1/auth/login",
        json={"email": "daniel@example.com", "password": password},
        headers=headers,
    )


async def test_one_visitor_using_up_the_attempts_does_not_lock_out_another(
    client: AsyncClient, make_user
) -> None:
    await make_user(password=PASSWORD)
    for _ in range(10):
        assert (await _login(client, _from(ANA))).status_code == 401
    assert (await _login(client, _from(ANA), PASSWORD)).status_code == 429
    assert (await _login(client, _from(LUIS), PASSWORD)).status_code == 200


@pytest.mark.parametrize("secret", ["wrong", None])
async def test_an_address_nobody_vouches_for_changes_nothing(
    client: AsyncClient, secret: str | None
) -> None:
    for i in range(10):
        assert (await _login(client, _from(f"203.0.113.{i}", secret))).status_code == 401
    assert (await _login(client, _from("203.0.113.99", secret))).status_code == 429
    assert (await _login(client, {})).status_code == 429


async def test_changing_the_password_counts_per_visitor(client: AsyncClient, make_user) -> None:
    await make_user(password=PASSWORD)
    access = (await _login(client, _from(LUIS), PASSWORD)).json()["access_token"]

    async def change(ip: str) -> int:
        response = await client.post(
            "/api/v1/auth/change-password",
            json={"current_password": "nope", "new_password": "another-long-password"},
            headers=_from(ip) | {"Authorization": f"Bearer {access}"},
        )
        return response.status_code

    assert [await change(ANA) for _ in range(11)] == [400] * 10 + [429]
    assert await change(LUIS) == 400


async def test_joining_counts_per_visitor(client: AsyncClient, make_user) -> None:
    await make_user(password=PASSWORD)
    access = (await _login(client, _from(LUIS), PASSWORD)).json()["access_token"]

    async def join(ip: str) -> int:
        response = await client.post(
            "/api/v1/households/join",
            json={"code": "ZZZZZZZZ"},
            headers=_from(ip) | {"Authorization": f"Bearer {access}"},
        )
        return response.status_code

    assert [await join(ANA) for _ in range(21)] == [400] * 20 + [429]
    assert await join(LUIS) == 400


@pytest.mark.parametrize(
    ("route", "body", "accepted"),
    [
        ("forgot-password", {"email": "nobody@example.com"}, 202),
        ("reset-password", {"token": "invented", "new_password": "another-long-password"}, 400),
    ],
)
async def test_recovering_the_password_counts_per_visitor(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
    route: str,
    body: dict[str, str],
    accepted: int,
) -> None:
    monkeypatch.setattr(get_settings(), "rate_limit_password_reset_per_minute", 3)
    monkeypatch.setattr("family_api.services.password_reset.send_reset_link", _nothing)
    app = client._transport.app  # type: ignore[attr-defined]
    app.dependency_overrides[get_email_sender] = lambda: FakeSender()

    async def ask(ip: str) -> int:
        response = await client.post(f"/api/v1/auth/{route}", json=body, headers=_from(ip))
        return response.status_code

    assert [await ask(ANA) for _ in range(4)] == [accepted] * 3 + [429]
    assert await ask(LUIS) == accepted


async def _nothing(*_: object) -> None:
    """Looking the account up is not what is measured here."""
