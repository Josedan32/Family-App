import secrets
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import Household, HouseholdMember, InviteCode
from family_api.db.models.seeded import VisibilitySetting
from family_api.db.models.user import User
from family_api.errors import (
    AlreadyInHouseholdError,
    DomainError,
    InviteExhaustedError,
    InviteExpiredError,
    InviteNotFoundError,
    InviteRevokedError,
    MoveUnconfirmedError,
    NotFoundError,
)
from family_api.ids import new_id
from family_api.schemas.invite import JoinBlocker, JoinPreviewResponse
from family_api.services import household_move
from family_api.services.assignment import deal_in
from family_api.services.households import assert_not_in_household, seed_visibility
from family_api.services.members import require_admin

# FR-M1-03: excludes 0 O 1 I L so a code can be read aloud across a room.
INVITE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CODE_LENGTH = 8


def generate_code() -> str:
    return "".join(secrets.choice(INVITE_ALPHABET) for _ in range(CODE_LENGTH))


async def issue_invite(
    session: AsyncSession,
    member: HouseholdMember,
    role_granted: str,
    expires_in_days: int = 7,
    max_uses: int = 1,
) -> InviteCode:
    require_admin(member)
    invite = InviteCode(
        id=new_id(),
        household_id=member.household_id,
        code=generate_code(),
        role_granted=role_granted,
        expires_at=datetime.now(UTC) + timedelta(days=expires_in_days),
        max_uses=max_uses,
        uses=0,
        created_by=member.id,
    )
    session.add(invite)
    await session.flush()
    return invite


async def list_invites(
    session: AsyncSession, member: HouseholdMember
) -> list[InviteCode]:
    require_admin(member)
    rows = await session.scalars(
        select(InviteCode).where(InviteCode.household_id == member.household_id)
    )
    return list(rows)


async def revoke_invite(
    session: AsyncSession, member: HouseholdMember, invite_id: UUID
) -> None:
    require_admin(member)
    invite = await session.scalar(
        select(InviteCode).where(
            InviteCode.id == invite_id, InviteCode.household_id == member.household_id
        )
    )
    if invite is None:
        raise NotFoundError
    if invite.revoked_at is None:
        invite.revoked_at = datetime.now(UTC)
    await session.flush()


async def lock_valid_invite(session: AsyncSession, code: str) -> InviteCode:
    """The invite, held until the transaction ends, or why it cannot be used."""
    # The household first, as in a move: the two never wait for each other.
    household_id = await _household_of(session, code)
    await session.execute(
        select(Household.id)
        .where(Household.id == household_id)
        .with_for_update(read=True, key_share=True)
    )
    # FOR UPDATE serializes concurrent redemptions of the same code (INV-D-05).
    # The CHECK constraint on (uses <= max_uses) is the backstop if this is
    # ever bypassed.
    invite = await session.scalar(
        select(InviteCode)
        .where(InviteCode.code == code.upper())
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if invite is None:
        raise InviteNotFoundError
    if invite.revoked_at is not None:
        raise InviteRevokedError
    if invite.expires_at <= datetime.now(UTC):
        raise InviteExpiredError
    if invite.uses >= invite.max_uses:
        raise InviteExhaustedError
    return invite


async def _household_of(session: AsyncSession, code: str) -> UUID:
    household_id: UUID | None = await session.scalar(
        select(InviteCode.household_id).where(InviteCode.code == code.upper())
    )
    if household_id is None:
        raise InviteNotFoundError
    return household_id


async def redeem_invite(
    session: AsyncSession, user: User, code: str, move: bool = False
) -> HouseholdMember:
    """Enter the household of the code. With `move`, leaving the one they are in."""
    if not move:
        await assert_not_in_household(session, user)
    # Two requests of the same person take turns.
    await session.execute(
        select(User.id).where(User.id == user.id).with_for_update(key_share=True)
    )
    before = await household_move.last_membership(session, user.id)
    if before is not None:
        household_id = await _household_of(session, code)
        await household_move.lock_households(session, before.household_id, household_id)
        await session.refresh(before)
        if before.status != "inactive" and (not move or before.household_id == household_id):
            raise AlreadyInHouseholdError
    invite = await lock_valid_invite(session, code)
    carries = before is not None and before.household_id != invite.household_id
    if before is not None and carries:
        if not move:
            raise MoveUnconfirmedError
        household = await session.get_one(Household, invite.household_id)
        refusal = await household_move.why_not(session, before, household.currency)
        if refusal is not None:
            raise refusal
        await household_move.leave(session, before)

    invite.uses += 1
    member = await household_move.take_place(
        session, user.id, invite.household_id, invite.role_granted
    )
    known = await session.scalar(
        select(VisibilitySetting.id).where(VisibilitySetting.member_id == member.id).limit(1)
    )
    if known is None:
        seed_visibility(session, member)
        await session.flush()
    if before is not None and carries:
        await household_move.carry(session, before, member)
    await deal_in(session, member)
    return member


async def preview_invite(
    session: AsyncSession, user: User, code: str
) -> JoinPreviewResponse:
    """What entering with this code would do. Changes nothing."""
    invite = await lock_valid_invite(session, code)
    household = await session.get_one(Household, invite.household_id)
    before = await household_move.last_membership(session, user.id)
    preview = JoinPreviewResponse(household_name=household.name)
    if before is None:
        return preview
    if before.household_id == household.id:
        if before.status != "inactive":
            preview.blocked_by = _blocker(AlreadyInHouseholdError())
        return preview
    current = await session.get_one(Household, before.household_id)
    refusal = await household_move.why_not(session, before, household.currency)
    luggage = await household_move.luggage(session, before, household.id)
    preview.moves = True
    preview.current_household_name = current.name
    preview.closes_current = await household_move.leaves_it_empty(session, before)
    preview.goes = luggage.goes
    preview.stays = await household_move.shared_records(session, before)
    preview.new_categories = luggage.new_categories
    preview.blocked_by = _blocker(refusal) if refusal is not None else None
    return preview


def _blocker(error: DomainError) -> JoinBlocker:
    return JoinBlocker(type=error.type_slug, title=error.title)
