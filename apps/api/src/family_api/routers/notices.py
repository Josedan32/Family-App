"""A member's own notices. Every route here must declare `HubMember`."""

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.session import get_session
from family_api.schemas.notice import (
    DismissNoticeRequest,
    NoticeResponse,
    NoticeSettings,
    NoticesResponse,
)
from family_api.security.hub import HubMember
from family_api.services import notices as notice_service

router = APIRouter(prefix="/me/hub/notices", tags=["notices"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]


@router.get("")
async def list_notices(member: HubMember, session: SessionDep) -> NoticesResponse:
    notices = await notice_service.current_notices(session, member)
    return NoticesResponse(notices=[NoticeResponse.model_validate(n) for n in notices])


@router.post("/dismiss", status_code=status.HTTP_204_NO_CONTENT)
async def dismiss_notice(
    body: DismissNoticeRequest, member: HubMember, session: SessionDep
) -> None:
    await notice_service.dismiss(session, member, body.key)
    await session.commit()


@router.get("/settings")
async def get_notice_settings(member: HubMember, session: SessionDep) -> NoticeSettings:
    return NoticeSettings(emails_enabled=await notice_service.emails_enabled(session, member))


@router.put("/settings")
async def update_notice_settings(
    body: NoticeSettings, member: HubMember, session: SessionDep
) -> NoticeSettings:
    await notice_service.set_emails_enabled(session, member, body.emails_enabled)
    await session.commit()
    return body
