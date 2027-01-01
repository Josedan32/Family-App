"""Each member's monthly plan: only their own, whatever their role.

Every route here must declare `HubMember`.
"""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.plan import Subcategory
from family_api.db.session import get_session
from family_api.periods import month_bounds, parse_period, today_in
from family_api.schemas.months import MONTH_PATTERN
from family_api.schemas.plan import (
    ChangeLineRequest,
    CreatedLineResponse,
    CreateLineRequest,
    CreateSubcategoryRequest,
    MonthPlanResponse,
    PlaceMovementRequest,
    PlanCategoryRef,
    PlanGoalResponse,
    PlanLineResponse,
    PlanMovementResponse,
    PlanNextResponse,
    PlanSectionResponse,
    PreviewPlanRequest,
    PreviewPlanResponse,
    RenameSubcategoryRequest,
    SaveSectionsRequest,
    SectionResponse,
    StartPlanRequest,
    SubcategoryResponse,
)
from family_api.schemas.transaction import CategoryRef
from family_api.security.hub import HubMember
from family_api.services import plan as plan_service
from family_api.services import plan_links as link_service
from family_api.services import plan_month as month_service
from family_api.services.plan import SectionInput, StartLine
from family_api.services.plan_month import LineFigures, Movement
from family_api.services.transactions import CategoryKindMismatchError

router = APIRouter(prefix="/me/hub/plan", tags=["monthly-plan"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]
MonthText = Annotated[str, Query(pattern=MONTH_PATTERN)]

_WRONG_KIND = HTTPException(
    status_code=422, detail="Category kind does not match the section"
)


def _ref(ref_id: UUID | None, name: str | None) -> CategoryRef | None:
    return CategoryRef(id=ref_id, name=name) if ref_id and name else None


def _movement(movement: Movement) -> PlanMovementResponse:
    return PlanMovementResponse.model_validate(
        {
            "source": movement.source, "id": movement.id, "kind": movement.kind,
            "name": movement.name, "amount_minor": movement.amount_minor,
            "occurred_on": movement.occurred_on, "payment_method": movement.payment_method,
            "category": _ref(movement.category_id, movement.category_name),
            "subcategory": _ref(movement.subcategory_id, movement.subcategory_name),
        }
    )


def _line(figures: LineFigures) -> PlanLineResponse:
    response = PlanLineResponse(
        # A card may ask twice in one month, with two cut-offs due in it.
        key=f"{figures.source}:{figures.source_id}:{figures.due_on}",
        source=figures.source, source_id=figures.source_id, name=figures.name,
        planned_minor=figures.planned_minor, real_minor=figures.real_minor,
        remaining_minor=figures.remaining_minor, over_minor=figures.over_minor,
        used_bp=figures.used_bp, counted_minor=figures.counted_minor, due_on=figures.due_on,
        done=figures.done, done_on=figures.done_on, late=figures.late, near=figures.near,
        is_estimate=figures.is_estimate,
        movements=[_movement(movement) for movement in figures.movements],
        goal=(
            PlanGoalResponse.model_validate(figures.goal, from_attributes=True)
            if figures.goal else None
        ),
    )
    line = figures.line
    if line is not None:
        response.due_day = line.due_day
        response.starts_month, response.ends_month = line.starts_month, line.ends_month
        response.months = line.months
        response.counts_next_month = line.counts_next_month
        response.is_reserved = line.is_reserved
        if line.category_id and figures.category_name:
            response.category = PlanCategoryRef(
                id=line.category_id, name=figures.category_name, icon=figures.category_icon
            )
        response.subcategory = _ref(line.subcategory_id, figures.subcategory_name)
    return response


async def _month(
    session: AsyncSession, member: HouseholdMember, period: str | None
) -> MonthPlanResponse:
    household = await session.get_one(Household, member.household_id)
    month, _ = parse_period(period, household.timezone)
    plan = await month_service.month_plan(
        session, member, month, today_in(household.timezone)
    )
    return MonthPlanResponse(
        period=plan.month, currency=household.currency, today=plan.today,
        starts_month=plan.starts_month,
        sections=[
            PlanSectionResponse.model_validate(
                {
                    "id": s.id, "name": s.name, "kind": s.kind, "total_minor": s.total_minor,
                    "lines": [_line(line) for line in s.lines],
                }
            )
            for s in plan.sections
        ],
        unplanned=[_movement(movement) for movement in plan.unplanned],
        unplanned_income_minor=plan.unplanned_income_minor,
        unplanned_expenses_minor=plan.unplanned_expenses_minor,
        left_minor=plan.left_minor, done_count=plan.done_count,
        total_count=plan.total_count, pending_minor=plan.pending_minor,
        next=(
            PlanNextResponse(name=plan.next.name, due_on=plan.next.due_on)
            if plan.next and plan.next.due_on else None
        ),
    )


@router.get("")
async def get_month(
    member: HubMember, session: SessionDep, period: MonthText | None = None
) -> MonthPlanResponse:
    return await _month(session, member, period)


@router.post("/start", status_code=status.HTTP_201_CREATED)
async def start(
    body: StartPlanRequest, member: HubMember, session: SessionDep
) -> MonthPlanResponse:
    try:
        await plan_service.start(
            session, member,
            [StartLine(x.kind, x.line(body.period), x.recurring_rule_id) for x in body.lines],
        )
    except CategoryKindMismatchError:
        raise _WRONG_KIND from None
    await session.commit()
    return await _month(session, member, f"{body.period:%Y-%m}")


@router.post("/preview")
async def preview(
    body: PreviewPlanRequest, member: HubMember, session: SessionDep
) -> PreviewPlanResponse:
    """What a plan not saved yet would leave. Writes nothing."""
    household = await session.get_one(Household, member.household_id)
    left, debts = await month_service.left_with(
        session, member, body.period, today_in(household.timezone),
        body.income_minor, sum(body.out_minor),
    )
    return PreviewPlanResponse(
        left_minor=left, debts_minor=debts, currency=household.currency
    )


@router.post("/lines", status_code=status.HTTP_201_CREATED)
async def add_line(
    body: CreateLineRequest, member: HubMember, session: SessionDep
) -> CreatedLineResponse:
    try:
        line = await plan_service.add_line(
            session, member, body.section_id, body.line(body.starts_month),
            body.recurring_rule_id,
        )
    except CategoryKindMismatchError:
        raise _WRONG_KIND from None
    await session.commit()
    return CreatedLineResponse(id=line.id)


@router.put("/lines/{line_id}")
async def change_line(
    line_id: UUID, body: ChangeLineRequest, member: HubMember, session: SessionDep
) -> CreatedLineResponse:
    """The months before keep the old line, so the answer may bring a new id."""
    try:
        line = await plan_service.change_line(
            session, member, line_id, body.period, body.scope, body.line(body.period)
        )
    except CategoryKindMismatchError:
        raise _WRONG_KIND from None
    await session.commit()
    return CreatedLineResponse(id=line.id)


@router.delete("/lines/{line_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_line(
    line_id: UUID, member: HubMember, session: SessionDep, period: MonthText
) -> None:
    """From `period` on."""
    await plan_service.remove_line(session, member, line_id, month_bounds(period)[0])
    await session.commit()


@router.put("/sections")
async def save_sections(
    body: SaveSectionsRequest, member: HubMember, session: SessionDep
) -> list[SectionResponse]:
    sections = await plan_service.save_sections(
        session, member, [SectionInput(s.name, s.kind, s.id) for s in body.sections]
    )
    await session.commit()
    return [SectionResponse.model_validate(s, from_attributes=True) for s in sections]


@router.put("/movements/{source}/{movement_id}", status_code=status.HTTP_204_NO_CONTENT)
async def place_movement(
    source: Literal["transaction", "card_purchase"], movement_id: UUID,
    body: PlaceMovementRequest, member: HubMember, session: SessionDep,
) -> None:
    await link_service.place_existing(
        session, member, source, movement_id, body.plan_line_id, body.period
    )
    await session.commit()


def _subcategory(subcategory: Subcategory) -> SubcategoryResponse:
    return SubcategoryResponse.model_validate(subcategory, from_attributes=True)


@router.get("/subcategories")
async def list_subcategories(
    member: HubMember, session: SessionDep
) -> list[SubcategoryResponse]:
    return [_subcategory(s) for s in await plan_service.list_subcategories(session, member)]


@router.post("/subcategories", status_code=status.HTTP_201_CREATED)
async def add_subcategory(
    body: CreateSubcategoryRequest, member: HubMember, session: SessionDep
) -> SubcategoryResponse:
    subcategory = await plan_service.add_subcategory(
        session, member, body.category_id, body.name
    )
    await session.commit()
    return _subcategory(subcategory)


@router.patch("/subcategories/{subcategory_id}")
async def rename_subcategory(
    subcategory_id: UUID, body: RenameSubcategoryRequest, member: HubMember,
    session: SessionDep,
) -> SubcategoryResponse:
    subcategory = await plan_service.rename_subcategory(
        session, member, subcategory_id, body.name
    )
    await session.commit()
    return _subcategory(subcategory)


@router.delete(
    "/subcategories/{subcategory_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def remove_subcategory(
    subcategory_id: UUID, member: HubMember, session: SessionDep
) -> None:
    await plan_service.remove_subcategory(session, member, subcategory_id)
    await session.commit()
