import asyncio
import json
import logging

import httpx
import pytest

from family_api.config import Settings
from family_api.services import email as email_service
from family_api.services.email import (
    EmailMessage,
    FakeSender,
    ResendSender,
    build_sender,
    password_changed_email,
    password_reset_email,
)

EMAIL_VARS = {
    "resend_api_key": "re_test_key",
    "email_from": "Family Hub <hola@example.com>",
    "web_base_url": "https://app.example.com",
}
MESSAGE = EmailMessage(
    to="persona@example.com",
    subject="Asunto",
    text="Cuerpo secreto",
    html="<p>Cuerpo secreto</p>",
    idempotency_key="prueba/1",
)


def settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "database_url": "postgresql+asyncpg://u:p@localhost/db",
        "jwt_secret": "x" * 48,
        "environment": "production",
        "resend_api_key": "",
        "email_from": "",
        "web_base_url": "",
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)  # type: ignore[arg-type]


def resend(handler: httpx.MockTransport) -> ResendSender:
    return ResendSender("re_test_key", "Family Hub <hola@example.com>", transport=handler)


@pytest.mark.parametrize("missing", list(EMAIL_VARS))
def test_sending_is_off_when_any_variable_is_missing(missing: str) -> None:
    assert build_sender(settings(**{**EMAIL_VARS, missing: ""})) is None


def test_only_production_sends_real_email() -> None:
    assert isinstance(build_sender(settings(**EMAIL_VARS)), ResendSender)
    for environment in ("development", "test"):
        sender = build_sender(settings(**EMAIL_VARS, environment=environment))
        assert isinstance(sender, FakeSender)


async def test_resend_receives_both_versions_and_an_idempotency_key() -> None:
    requests: list[httpx.Request] = []

    def accept(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, json={"id": "1"})

    assert await resend(httpx.MockTransport(accept)).send(MESSAGE) is True

    (request,) = requests
    assert (request.method, str(request.url)) == ("POST", "https://api.resend.com/emails")
    assert request.headers["Authorization"] == "Bearer re_test_key"
    assert request.headers["Idempotency-Key"] == "prueba/1"
    assert json.loads(request.content) == {
        "from": "Family Hub <hola@example.com>",
        "to": ["persona@example.com"],
        "subject": "Asunto",
        "text": "Cuerpo secreto",
        "html": "<p>Cuerpo secreto</p>",
    }


async def test_a_rejected_email_logs_the_status_and_nothing_else(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)

    def reject(_: httpx.Request) -> httpx.Response:
        return httpx.Response(422, json={"message": "persona@example.com is not valid"})

    assert await resend(httpx.MockTransport(reject)).send(MESSAGE) is False

    assert "422" in caplog.text
    for private in ("persona", "secreto", "Asunto", "re_test_key"):
        assert private not in caplog.text


async def test_a_network_failure_is_logged_without_details(
    caplog: pytest.LogCaptureFixture,
) -> None:
    def fail(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("could not reach persona@example.com")

    assert await resend(httpx.MockTransport(fail)).send(MESSAGE) is False

    assert "ConnectError" in caplog.text
    assert "persona" not in caplog.text


async def test_the_whole_send_has_a_time_limit(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    assert email_service.TIMEOUT_SECONDS == 10
    monkeypatch.setattr(email_service, "TIMEOUT_SECONDS", 0.01)

    async def hang(_: httpx.Request) -> httpx.Response:
        await asyncio.sleep(5)
        return httpx.Response(200)

    await asyncio.wait_for(resend(httpx.MockTransport(hang)).send(MESSAGE), timeout=1)

    assert "TimeoutError" in caplog.text


@pytest.mark.parametrize(
    ("environment", "base_url", "shown"),
    [
        ("development", "http://localhost:3005", True),
        # A deployment that forgot ENVIRONMENT=production must not log links.
        ("development", "https://app.example.com", False),
        ("test", "http://localhost:3005", False),
    ],
)
async def test_the_fake_sender_keeps_messages_and_prints_only_on_a_local_machine(
    environment: str, base_url: str, shown: bool, capsys: pytest.CaptureFixture[str]
) -> None:
    sender = build_sender(
        settings(**{**EMAIL_VARS, "web_base_url": base_url}, environment=environment)
    )
    assert isinstance(sender, FakeSender)

    await sender.send(MESSAGE)

    assert list(sender.sent) == [MESSAGE]
    assert ("Cuerpo secreto" in capsys.readouterr().out) is shown


def test_the_reset_email_carries_the_link_after_the_hash_in_both_versions() -> None:
    message = password_reset_email(
        to="persona@example.com",
        token="abc_-123",
        web_base_url="https://app.example.com/",
        ttl_minutes=30,
        idempotency_key="password-reset/1",
    )
    link = "https://app.example.com/restablecer#token=abc_-123"
    assert link in message.text
    assert f'href="{link}"' in message.html
    assert "30 minutos" in message.text
    assert "30 minutos" in message.html


def test_no_email_loads_anything_from_outside() -> None:
    messages = [
        password_reset_email(
            to="persona@example.com", token="t", web_base_url="https://app.example.com",
            ttl_minutes=30, idempotency_key="a",
        ),
        password_changed_email(
            to="persona@example.com", web_base_url="https://app.example.com",
            idempotency_key="b",
        ),
    ]
    for message in messages:
        assert message.text
        for loader in ("<img", "src=", "url(", "<link", "<script", "<style"):
            assert loader not in message.html
    assert messages[1].subject == "Tu contraseña cambió"
