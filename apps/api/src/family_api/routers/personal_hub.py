"""Each member's personal hub: only their own data, whatever their role.

Every route here must declare `HubMember`.
"""

from dataclasses import asdict
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import Household
from family_api.db.session import get_session
from family_api.periods import parse_period, today_in
from family_api.schemas.finance_summary import MonthlySummaryResponse
from family_api.schemas.personal_hub import (
    BudgetLimitResponse,
    BudgetLine,
    CategorySlice,
    FinanceOverviewResponse,
    HubAccessResponse,
    MonthPoint,
    SetBudgetRequest,
    UpcomingItemResponse,
    UpcomingResponse,
)
from family_api.schemas.transaction import CategoryRef
from family_api.security.hub import HubMember
from family_api.services import budgets as budget_service
from family_api.services import personal_finance as personal_finance_service
from family_api.services import upcoming as upcoming_service
from family_api.services.transactions import CategoryKindMismatchError

router = APIRouter(prefix="/me/hub", tags=["personal-hub"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]
Period = Annotated[str | None, Query(pattern=r"^(19|20)\d{2}-(0[1-9]|1[0-2])$")]


@router.get("/access")
async def hub_access(_: HubMember) -> HubAccessResponse:
    return HubAccessResponse(enabled=True)


@router.get("/finance-overview")
async def finance_overview(
    member: HubMember, session: SessionDep, period: Period = None
) -> FinanceOverviewResponse:
    household = await session.get_one(Household, member.household_id)
    start, end = parse_period(period, household.timezone)
    overview = await personal_finance_service.finance_overview(
        session, member, start, end, today_in(household.timezone)
    )
    shown = f"{start.year:04d}-{start.month:02d}"
    return FinanceOverviewResponse(
        period=shown,
        currency=household.currency,
        summary=MonthlySummaryResponse(
            period=shown, currency=household.currency, **asdict(overview.summary)
        ),
        categories=[CategorySlice.model_validate(c) for c in overview.categories],
        months=[MonthPoint.model_validate(m) for m in overview.months],
        budgets=[BudgetLine.model_validate(b) for b in overview.budgets],
        uncategorized_card_minor=overview.uncategorized_card_minor,
        category_usage=overview.category_usage,
    )


@router.get("/upcoming")
async def upcoming(member: HubMember, session: SessionDep) -> UpcomingResponse:
    household = await session.get_one(Household, member.household_id)
    today = today_in(household.timezone)
    items = await upcoming_service.list_upcoming(session, member, today)
    return UpcomingResponse(
        items=[
            UpcomingItemResponse(
                kind=item.kind,
                source_id=item.source_id,
                name=item.name,
                due_on=item.due_on,
                amount_minor=item.amount_minor,
                currency=household.currency,
                category=(
                    CategoryRef(id=item.category_id, name=item.category_name)
                    if item.category_id and item.category_name
                    else None
                ),
                frequency=item.frequency,
                overdue=item.due_on < today,
            )
            for item in items
        ]
    )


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
