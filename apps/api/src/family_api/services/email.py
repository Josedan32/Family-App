"""Outgoing email.

Resend's HTTPS API, never SMTP: the host blocks the SMTP ports on its free
plan. A sender never raises and never logs who an email was for or what it
said, so a failed email cannot undo the work that caused it. It answers
whether the email was accepted, for whoever has to try again.
"""

import asyncio
import logging
from collections import deque
from dataclasses import dataclass
from functools import lru_cache
from html import escape
from typing import Protocol
from urllib.parse import urlsplit

import httpx

from family_api.config import Settings, get_settings

logger = logging.getLogger(__name__)

RESEND_URL = "https://api.resend.com/emails"
TIMEOUT_SECONDS = 10.0
LOCAL_HOSTS = {"localhost", "127.0.0.1"}


@dataclass(frozen=True)
class EmailMessage:
    to: str
    subject: str
    text: str
    html: str
    idempotency_key: str


class EmailSender(Protocol):
    async def send(self, message: EmailMessage) -> bool: ...


class ResendSender:
    def __init__(
        self,
        api_key: str,
        sender: str,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self._sender = sender
        self._transport = transport

    async def send(self, message: EmailMessage) -> bool:
        try:
            # httpx times each phase separately; this bounds the whole send.
            async with (
                asyncio.timeout(TIMEOUT_SECONDS),
                httpx.AsyncClient(transport=self._transport, timeout=TIMEOUT_SECONDS) as client,
            ):
                response = await client.post(
                    RESEND_URL,
                    headers={
                        "Authorization": f"Bearer {self._api_key}",
                        "Idempotency-Key": message.idempotency_key,
                    },
                    json={
                        "from": self._sender,
                        "to": [message.to],
                        "subject": message.subject,
                        "text": message.text,
                        "html": message.html,
                    },
                )
        except Exception as error:
            # The type only: the message of an exception may quote the request.
            logger.warning("Email not sent: %s", type(error).__name__)
            return False
        if not response.is_success:
            logger.warning("Email not sent: status %s", response.status_code)
        return response.is_success


class FakeSender:
    """Keeps messages instead of sending them. Everywhere but production."""

    def __init__(self, *, echo: bool = False) -> None:
        self.sent: deque[EmailMessage] = deque(maxlen=100)
        self._echo = echo

    async def send(self, message: EmailMessage) -> bool:
        self.sent.append(message)
        if self._echo:
            print(f"[email] {message.subject}\n{message.text}", flush=True)
        return True


def build_sender(settings: Settings) -> EmailSender | None:
    """`None` when any email variable is missing: sending is off."""
    if not (settings.resend_api_key and settings.email_from and settings.web_base_url):
        return None
    if settings.environment == "production":
        return ResendSender(settings.resend_api_key, settings.email_from)
    # The second condition covers a deployment that forgot ENVIRONMENT=production.
    is_local = urlsplit(settings.web_base_url).hostname in LOCAL_HOSTS
    return FakeSender(echo=settings.environment == "development" and is_local)


@lru_cache
def get_email_sender() -> EmailSender | None:
    return build_sender(get_settings())


def _html(paragraphs: list[str], link: str, link_text: str) -> str:
    body = "".join(f"<p>{escape(paragraph)}</p>" for paragraph in paragraphs)
    return (
        '<!doctype html><html lang="es"><body>'
        f'{body}<p><a href="{escape(link)}">{escape(link_text)}</a></p>'
        "</body></html>"
    )


def password_reset_email(
    *, to: str, token: str, web_base_url: str, ttl_minutes: int, idempotency_key: str
) -> EmailMessage:
    # After the `#`, so the browser never sends the token to the web host.
    link = f"{web_base_url.rstrip('/')}/restablecer#token={token}"
    paragraphs = [
        "Recibimos una solicitud para cambiar tu contraseña de Family Hub.",
        f"El enlace vence en {ttl_minutes} minutos y sirve una sola vez.",
        "Si no fuiste tú, ignora este correo: tu contraseña sigue igual.",
    ]
    return EmailMessage(
        to=to,
        subject="Restablece tu contraseña",
        text="\n\n".join([*paragraphs, f"Cambiar la contraseña: {link}"]),
        html=_html(paragraphs, link, "Cambiar la contraseña"),
        idempotency_key=idempotency_key,
    )


def password_changed_email(
    *, to: str, web_base_url: str, idempotency_key: str
) -> EmailMessage:
    link = f"{web_base_url.rstrip('/')}/recuperar"
    paragraphs = [
        "La contraseña de tu cuenta de Family Hub cambió y se cerraron todas las sesiones.",
        "Si fuiste tú, no tienes que hacer nada.",
        "Si no fuiste tú, recupera tu cuenta con una contraseña nueva.",
    ]
    return EmailMessage(
        to=to,
        subject="Tu contraseña cambió",
        text="\n\n".join([*paragraphs, f"Recuperar mi cuenta: {link}"]),
        html=_html(paragraphs, link, "Recuperar mi cuenta"),
        idempotency_key=idempotency_key,
    )


def notices_email(
    *, to: str, lines: list[str], payment_is_coming: bool, web_base_url: str,
    idempotency_key: str,
) -> EmailMessage:
    """The subject never names what is inside: it shows on a locked phone."""
    link = f"{web_base_url.rstrip('/')}/ajustes/avisos"
    link_text = "Dejar de recibir estos correos"
    paragraphs = ["Esto es lo que tienes pendiente en Family Hub:", *lines]
    return EmailMessage(
        to=to,
        subject=(
            "Tienes un pago por vencer"
            if payment_is_coming
            else "Tienes avisos pendientes en Family Hub"
        ),
        text="\n\n".join([*paragraphs, f"{link_text}: {link}"]),
        html=_html(paragraphs, link, link_text),
        idempotency_key=idempotency_key,
    )
