"""The rules of the caller's own recurring movements (docs/visibility-rules.md §5.6)."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import Household
from family_api.db.session import get_session
from family_api.schemas.recurring import RecurringRuleResponse, UpdateRecurringRuleRequest
from family_api.schemas.transaction import CategoryRef
from family_api.services import recurring_rules as rule_service
from family_api.services.members import CurrentMember
from family_api.services.recurring_rules import RuleWithCategories
from family_api.services.transactions import CategoryKindMismatchError

router = APIRouter(prefix="/me/recurring-rules", tags=["own-finance"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]


async def _response(session: AsyncSession, found: RuleWithCategories) -> RecurringRuleResponse:
    rule, categories = found
    household = await session.get(Household, rule.household_id)
    assert household is not None
    return RecurringRuleResponse(
        id=rule.id, kind=rule.kind,
        categories=[CategoryRef(id=cid, name=name) for cid, name in categories],
        amount_minor=rule.amount_minor, currency=household.currency, name=rule.name,
        note=rule.note, payment_method=rule.payment_method, frequency=rule.frequency,
        starts_on=rule.starts_on, next_on=rule.next_on, is_active=rule.is_active,
    )


@router.get("")
async def list_rules(member: CurrentMember, session: SessionDep) -> list[RecurringRuleResponse]:
    return [
        await _response(session, found)
        for found in await rule_service.list_rules(session, member)
    ]


@router.patch("/{rule_id}")
async def update_rule(
    rule_id: UUID, body: UpdateRecurringRuleRequest, member: CurrentMember, session: SessionDep
) -> RecurringRuleResponse:
    try:
        found = await rule_service.update(
            session, member, rule_id, body.model_dump(exclude_unset=True)
        )
    except CategoryKindMismatchError:
        raise HTTPException(status_code=422, detail="Category kind mismatch") from None
    await session.commit()
    return await _response(session, found)


@router.post("/{rule_id}/pause")
async def pause_rule(
    rule_id: UUID, member: CurrentMember, session: SessionDep
) -> RecurringRuleResponse:
    found = await rule_service.pause(session, member, rule_id)
    await session.commit()
    return await _response(session, found)


@router.post("/{rule_id}/resume")
async def resume_rule(
    rule_id: UUID, member: CurrentMember, session: SessionDep
) -> RecurringRuleResponse:
    found = await rule_service.resume(session, member, rule_id)
    await session.commit()
    return await _response(session, found)


@router.delete("/{rule_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_rule(rule_id: UUID, member: CurrentMember, session: SessionDep) -> None:
    await rule_service.remove(session, member, rule_id)
    await session.commit()
