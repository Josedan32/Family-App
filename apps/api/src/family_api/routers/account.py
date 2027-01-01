from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.session import get_session
from family_api.schemas.account import DeleteAccountRequest, DeletionPreviewResponse
from family_api.security.deps import CurrentUser
from family_api.services import account_deletion

router = APIRouter(prefix="/me/account/deletion", tags=["profile"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]


@router.get("")
async def preview(user: CurrentUser, session: SessionDep) -> DeletionPreviewResponse:
    return await account_deletion.preview_deletion(session, user)


@router.post("", status_code=status.HTTP_204_NO_CONTENT)
async def delete_my_account(
    body: DeleteAccountRequest, user: CurrentUser, session: SessionDep
) -> None:
    """A POST: it carries the password, which a DELETE cannot hold."""
    await account_deletion.delete_account(session, user, body.password)
    await session.commit()
