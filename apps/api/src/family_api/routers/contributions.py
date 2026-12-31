from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.contribution import Contribution, ContributionPeriod
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.user import User
from family_api.db.session import get_session
from family_api.errors import NotFoundError
from family_api.schemas.contribution import (
    ContributionResponse,
    CreateContributionRequest,
    CreatePeriodRequest,
    PeriodDetailResponse,
    PeriodMemberRow,
    PeriodResponse,
    PledgeItem,
    SetPledgesRequest,
    UpdateContributionRequest,
    UpdatePeriodRequest,
)
from family_api.services import contributions as contribution_service
from family_api.services import household_expenses as ledger_service
from family_api.services.members import (
    CurrentMember,
    assert_still_members,
    require_admin,
)

router = APIRouter(prefix="/contribution-periods", tags=["contributions"])
contributions_router = APIRouter(prefix="/contributions", tags=["contributions"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]


async def _currency(session: AsyncSession, household_id: UUID) -> str:
    household = await session.get(Household, household_id)
    assert household is not None
    return household.currency


async def _detail(
    session: AsyncSession, member: HouseholdMember, period: ContributionPeriod
) -> PeriodDetailResponse:
    collected, contributed, pledged = await contribution_service.period_totals(
        session, period.id
    )
    rows = (
        await session.execute(
            select(HouseholdMember.id, User.display_name)
            .join(User, User.id == HouseholdMember.user_id)
            .where(
                HouseholdMember.household_id == member.household_id,
                # Whoever was removed stays in the periods they took part in.
                or_(
                    HouseholdMember.status == "active",
                    HouseholdMember.id.in_({*contributed, *pledged}),
                ),
            )
        )
    ).all()

    return PeriodDetailResponse(
        id=period.id, period_month=period.period_month, status=period.status,
        goal_amount_minor=period.goal_amount_minor, collected_minor=collected,
        pledged_minor=sum(pledged.values()),
        progress=collected / period.goal_amount_minor if period.goal_amount_minor else 0.0,
        currency=await _currency(session, member.household_id),
        members=[
            PeriodMemberRow(
                member_id=member_id, display_name=name,
                pledged_minor=pledged.get(member_id, 0),
                contributed_minor=contributed.get(member_id, 0),
                missing_minor=max(
                    pledged.get(member_id, 0) - contributed.get(member_id, 0), 0
                ),
            )
            for member_id, name in rows
        ],
    )


async def _replace_pledges(
    session: AsyncSession,
    member: HouseholdMember,
    period: ContributionPeriod,
    pledges: list[PledgeItem],
) -> None:
    """Whoever was removed keeps the pledge they had, and takes no other."""
    require_admin(member)
    _, _, current = await contribution_service.period_totals(session, period.id)
    await assert_still_members(
        session, member.household_id,
        {p.member_id for p in pledges if current.get(p.member_id) != p.expected_amount_minor},
    )
    await contribution_service.set_pledges(
        session, member, period.id,
        [(p.member_id, p.expected_amount_minor) for p in pledges],
    )


@router.get("")
async def list_periods(
    member: CurrentMember,
    session: SessionDep,
    status_filter: Literal["open", "closed"] | None = None,
) -> list[PeriodResponse]:
    periods = await contribution_service.list_periods(session, member, status_filter)
    currency = await _currency(session, member.household_id)
    return [
        PeriodResponse(
            id=p.id, period_month=p.period_month,
            goal_amount_minor=p.goal_amount_minor, status=p.status, currency=currency,
        )
        for p in periods
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_period(
    body: CreatePeriodRequest, member: CurrentMember, session: SessionDep
) -> PeriodResponse:
    period = await contribution_service.open_period(
        session, member, body.period_month, body.goal_amount_minor
    )
    if body.pledges:
        await _replace_pledges(session, member, period, body.pledges)
    await session.commit()
    return PeriodResponse(
        id=period.id, period_month=period.period_month,
        goal_amount_minor=period.goal_amount_minor, status=period.status,
        currency=await _currency(session, member.household_id),
    )


@router.get("/current")
async def current_period(
    member: CurrentMember, session: SessionDep
) -> PeriodDetailResponse:
    """Always visible to every household member (FR-M4-07)."""
    period = await contribution_service.get_open_period(session, member.household_id)
    if period is None:
        raise NotFoundError
    return await _detail(session, member, period)


@router.get("/{period_id}")
async def get_period(
    period_id: UUID, member: CurrentMember, session: SessionDep
) -> PeriodDetailResponse:
    """Always visible to every household member (FR-M4-07)."""
    period = await contribution_service._load_period(session, member, period_id)
    return await _detail(session, member, period)


@router.patch("/{period_id}")
async def update_period(
    period_id: UUID,
    body: UpdatePeriodRequest,
    member: CurrentMember,
    session: SessionDep,
) -> PeriodResponse:
    period = await contribution_service.update_period(
        session, member, period_id, body.goal_amount_minor
    )
    await session.commit()
    return PeriodResponse(
        id=period.id, period_month=period.period_month,
        goal_amount_minor=period.goal_amount_minor, status=period.status,
        currency=await _currency(session, member.household_id),
    )


@router.post("/{period_id}/close")
async def close_period(
    period_id: UUID, member: CurrentMember, session: SessionDep
) -> PeriodResponse:
    period = await contribution_service.close_period(session, member, period_id)
    await session.commit()
    return PeriodResponse(
        id=period.id, period_month=period.period_month,
        goal_amount_minor=period.goal_amount_minor, status=period.status,
        currency=await _currency(session, member.household_id),
    )


@router.post("/{period_id}/reopen")
async def reopen_period(
    period_id: UUID, member: CurrentMember, session: SessionDep
) -> PeriodResponse:
    period = await contribution_service.reopen_period(session, member, period_id)
    await session.commit()
    return PeriodResponse(
        id=period.id, period_month=period.period_month,
        goal_amount_minor=period.goal_amount_minor, status=period.status,
        currency=await _currency(session, member.household_id),
    )


@router.put("/{period_id}/pledges")
async def set_pledges(
    period_id: UUID,
    body: SetPledgesRequest,
    member: CurrentMember,
    session: SessionDep,
) -> PeriodDetailResponse:
    period = await contribution_service._load_period(session, member, period_id)
    await _replace_pledges(session, member, period, body.pledges)
    await session.commit()
    return await _detail(session, member, period)


def _contribution_response(
    contribution: Contribution, currency: str, category_ids: list[UUID]
) -> ContributionResponse:
    return ContributionResponse(
        id=contribution.id, member_id=contribution.member_id,
        amount_minor=contribution.amount_minor, currency=currency,
        paid_on=contribution.paid_on, note=contribution.note,
        expense_transaction_id=contribution.expense_transaction_id,
        category_ids=category_ids, in_kind=contribution.in_kind,
    )


async def _single_response(
    session: AsyncSession, contribution: Contribution, household_id: UUID
) -> ContributionResponse:
    chosen = await contribution_service.chosen_category_ids(session, [contribution])
    return _contribution_response(
        contribution, await _currency(session, household_id), chosen[contribution.id]
    )


@router.get("/{period_id}/contributions/mine")
async def list_own_contributions(
    period_id: UUID, member: CurrentMember, session: SessionDep
) -> list[ContributionResponse]:
    contributions = await contribution_service.list_own_contributions(
        session, member, period_id
    )
    currency = await _currency(session, member.household_id)
    chosen = await contribution_service.chosen_category_ids(session, contributions)
    return [_contribution_response(c, currency, chosen[c.id]) for c in contributions]


@router.post("/{period_id}/contributions", status_code=status.HTTP_201_CREATED)
async def record_contribution(
    period_id: UUID,
    body: CreateContributionRequest,
    member: CurrentMember,
    session: SessionDep,
) -> ContributionResponse:
    contribution = await contribution_service.record_contribution(
        session, member, period_id, body.amount_minor, body.paid_on, body.note,
        body.category_ids,
    )
    await session.commit()
    return await _single_response(session, contribution, member.household_id)


@contributions_router.patch("/{contribution_id}")
async def update_contribution(
    contribution_id: UUID,
    body: UpdateContributionRequest,
    member: CurrentMember,
    session: SessionDep,
) -> ContributionResponse:
    contribution = await ledger_service.update_contribution(
        session, member, contribution_id, body.model_dump(exclude_unset=True)
    )
    await session.commit()
    return await _single_response(session, contribution, member.household_id)


@contributions_router.delete("/{contribution_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_contribution(
    contribution_id: UUID, member: CurrentMember, session: SessionDep
) -> None:
    await ledger_service.delete_contribution(session, member, contribution_id)
    await session.commit()
