"""Called by our own scheduled jobs, never by a person."""

import secrets
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from family_api.config import get_settings
from family_api.db.session import get_session_factory
from family_api.errors import EmailUnavailableError
from family_api.schemas.notice import NoticeRunResponse
from family_api.services import notice_emails
from family_api.services.email import EmailSender, get_email_sender


async def _require_job_secret(x_job_secret: Annotated[str, Header()] = "") -> None:
    """The 404 of a route that does not exist, so nothing confirms this one does."""
    expected = get_settings().notices_job_secret
    # As bytes: compare_digest refuses text outside ASCII.
    if not expected or not secrets.compare_digest(x_job_secret.encode(), expected.encode()):
        raise HTTPException(status.HTTP_404_NOT_FOUND)


router = APIRouter(
    prefix="/internal", dependencies=[Depends(_require_job_secret)], include_in_schema=False
)


@router.post("/notices/send")
async def send_notices(
    factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
    sender: Annotated[EmailSender | None, Depends(get_email_sender)],
) -> NoticeRunResponse:
    if sender is None:
        raise EmailUnavailableError
    return NoticeRunResponse.model_validate(await notice_emails.send_all(factory, sender))
