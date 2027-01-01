from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.session import get_session
from family_api.security.deps import CurrentUser
from family_api.services.data_export import export_data

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

router = APIRouter(prefix="/me/export", tags=["profile"])


@router.get(
    "",
    response_class=Response,
    responses={200: {"content": {XLSX: {"schema": {"type": "string", "format": "binary"}}}}},
)
async def download_my_data(
    user: CurrentUser, session: Annotated[AsyncSession, Depends(get_session)]
) -> Response:
    """Also for someone without a household: what they kept is still theirs."""
    file = await export_data(session, user)
    return Response(
        file.content,
        media_type=XLSX,
        headers={
            "Content-Disposition": f'attachment; filename="{file.name}"',
            "Cache-Control": "no-store",
        },
    )
