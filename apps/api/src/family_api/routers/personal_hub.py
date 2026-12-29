"""The owner-only personal hub. Every route here must declare `HubMember`."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.session import get_session
from family_api.schemas.personal_hub import (
    BudgetLimitResponse,
    HubAccessResponse,
    SetBudgetRequest,
)
from family_api.security.hub import HubMember
from family_api.services import budgets as budget_service
from family_api.services.transactions import CategoryKindMismatchError

router = APIRouter(prefix="/me/hub", tags=["personal-hub"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]


@router.get("/access")
async def hub_access(_: HubMember) -> HubAccessResponse:
    return HubAccessResponse(enabled=True)


@router.put("/budgets/{category_id}")
async def set_budget(
    category_id: UUID, body: SetBudgetRequest, member: HubMember, session: SessionDep
) -> BudgetLimitResponse:
    try:
        await budget_service.set_budget(session, member, category_id, body.amount_minor)
    except CategoryKindMismatchError:
        raise HTTPException(
            status_code=422, detail="A budget needs an expense category"
        ) from None
    await session.commit()
    return BudgetLimitResponse(category_id=category_id, amount_minor=body.amount_minor)


@router.delete("/budgets/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_budget(category_id: UUID, member: HubMember, session: SessionDep) -> None:
    await budget_service.remove_budget(session, member, category_id)
    await session.commit()
