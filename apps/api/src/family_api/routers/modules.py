"""Which modules the caller sees. No route here answers for another member."""

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.session import get_session
from family_api.schemas.module import ModuleResponse, ModulesResponse, SwitchModuleRequest
from family_api.services import modules as module_service
from family_api.services.members import CurrentMember

router = APIRouter(prefix="/modules", tags=["modules"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]


@router.get("")
async def list_modules(member: CurrentMember, session: SessionDep) -> ModulesResponse:
    modules = await module_service.list_modules(session, member)
    return ModulesResponse(modules=[ModuleResponse.model_validate(m) for m in modules])


@router.put("/{key}", status_code=status.HTTP_204_NO_CONTENT)
async def switch_module(
    key: str, body: SwitchModuleRequest, member: CurrentMember, session: SessionDep
) -> None:
    await module_service.switch(session, member, key, body.enabled)
    await session.commit()
