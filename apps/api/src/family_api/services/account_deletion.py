"""Deleting an account, by its owner.

What is personal goes. What the household shares stays, because the others'
accounts depend on it, under a user that no longer says who it was. A household
with nobody left to use it goes too.
"""

from collections.abc import Sequence
from uuid import UUID

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.base import Base
from family_api.db.models.chore import ChoreCycleView, MemberAbsence
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.seeded import VisibilitySetting
from family_api.db.models.transaction import Transaction
from family_api.db.models.user import NO_PASSWORD, PasswordResetToken, RefreshToken, User
from family_api.errors import DomainError, IncorrectPasswordError
from family_api.ratelimit import check_rate_limit
from family_api.schemas.account import DeletionPreviewResponse, HouseholdFate
from family_api.schemas.invite import JoinBlocker
from family_api.security.passwords import verify_password
from family_api.services import household_move
from family_api.services.auth import lock_user

MAX_TRIES_PER_HOUR = 5
# Shown to the household, so in the user's language (docs/glossary.md §6).
DELETED_NAME = "Miembro eliminado"
# The movement a contribution or a household expense cannot exist without.
_KEPT_SOURCES = ("contribution", "household_expense")
# Of the household's tables, those that say something only about the person.
_ALSO_PERSONAL = (MemberAbsence, ChoreCycleView)


async def _memberships(session: AsyncSession, user_id: UUID) -> Sequence[HouseholdMember]:
    return (
        await session.scalars(
            select(HouseholdMember)
            .where(HouseholdMember.user_id == user_id)
            .order_by(HouseholdMember.joined_at, HouseholdMember.id)
            .execution_options(populate_existing=True)
        )
    ).all()


async def _why_not(
    session: AsyncSession, members: Sequence[HouseholdMember]
) -> DomainError | None:
    for member in members:
        home = await session.get_one(Household, member.household_id)
        refusal = await household_move.why_not(session, member, home.currency)
        if refusal is not None:
            return refusal
    return None


async def _someone_remains(session: AsyncSession, household_id: UUID, but: UUID) -> bool:
    """Whether anyone with an account was ever in it: their things may hang from it."""
    found = await session.scalar(
        select(HouseholdMember.id)
        .join(User, User.id == HouseholdMember.user_id)
        .where(
            HouseholdMember.household_id == household_id,
            User.id != but,
            User.password_hash != NO_PASSWORD,
        )
        .limit(1)
    )
    return found is not None


async def preview_deletion(session: AsyncSession, user: User) -> DeletionPreviewResponse:
    """What deleting the account would do. Changes nothing."""
    members = await _memberships(session, user.id)
    if not members:
        return DeletionPreviewResponse()
    last = members[-1]
    home = await session.get_one(Household, last.household_id)
    fate: HouseholdFate = "stays"
    if last.status == "inactive":
        fate = "left"
    elif await household_move.leaves_it_empty(session, last):
        remains = await _someone_remains(session, home.id, but=user.id)
        fate = "closes" if remains else "deleted"
    deletes = await household_move.personal_records(session, last)
    deletes["movements"] = await session.scalar(
        select(func.count()).where(
            Transaction.member_id == last.id, Transaction.source.not_in(_KEPT_SOURCES)
        )
    ) or 0
    refusal = await _why_not(session, members)
    return DeletionPreviewResponse(
        household_name=home.name,
        household=fate,
        deletes=deletes,
        blocked_by=refusal and JoinBlocker(type=refusal.type_slug, title=refusal.title),
    )


async def _delete_personal(session: AsyncSession, member_ids: Sequence[UUID]) -> None:
    """Parts go with their whole. Children first: some are held by RESTRICT."""
    order = {table.name: place for place, table in enumerate(Base.metadata.sorted_tables)}
    models = (*household_move.PERSONAL, *_ALSO_PERSONAL)
    for model in sorted(models, key=lambda m: order[m.__tablename__], reverse=True):
        mine = model.member_id.in_(member_ids)
        if model is Transaction:
            mine &= Transaction.source.not_in(_KEPT_SOURCES)
        await session.execute(
            delete(model).where(mine).execution_options(synchronize_session=False)
        )


async def _delete_household(session: AsyncSession, household_id: UUID) -> None:
    """Table by table: RESTRICT stops the cascade of the household itself."""
    for table in reversed(Base.metadata.sorted_tables):
        if "household_id" in table.c:
            await session.execute(delete(table).where(table.c.household_id == household_id))
    await session.execute(delete(Household.__table__).where(Household.id == household_id))  # type: ignore[arg-type]


async def _delete_unused(session: AsyncSession, user_ids: set[UUID]) -> None:
    """Closed accounts that no household's history names any more."""
    await session.execute(
        delete(User)
        .where(
            User.id.in_(user_ids),
            User.password_hash == NO_PASSWORD,
            ~select(HouseholdMember.id).where(HouseholdMember.user_id == User.id).exists(),
            ~select(Household.id).where(Household.created_by == User.id).exists(),
        )
        .execution_options(synchronize_session=False)
    )


async def _forget(session: AsyncSession, user: User) -> None:
    for model in (RefreshToken, PasswordResetToken):
        await session.execute(
            delete(model)
            .where(model.user_id == user.id)
            .execution_options(synchronize_session=False)
        )
    # `.invalid` is never a real address, so the old one is free again.
    user.email = f"{user.id}@deleted.invalid"
    user.password_hash = NO_PASSWORD
    user.display_name = DELETED_NAME
    user.photo_url = None
    user.birth_date = None
    user.personal_hub_enabled = False
    user.notice_emails_enabled = False
    user.disabled_modules = []
    user.welcome = "done"
    await session.flush()


async def delete_account(session: AsyncSession, user: User, password: str) -> None:
    check_rate_limit(f"account-deletion:{user.id}", MAX_TRIES_PER_HOUR, 3600)
    user = await lock_user(session, user.id)
    if not verify_password(password, user.password_hash):
        raise IncorrectPasswordError
    homes = {member.household_id for member in await _memberships(session, user.id)}
    await household_move.lock_households(session, *homes)
    members = await _memberships(session, user.id)
    refusal = await _why_not(session, members)
    if refusal is not None:
        raise refusal

    mine = [member.id for member in members]
    await _delete_personal(session, mine)
    await session.execute(
        update(VisibilitySetting)
        .where(VisibilitySetting.member_id.in_(mine))
        .values(level="private")
        .execution_options(synchronize_session=False)
    )
    for member in members:
        await household_move.leave(session, member)
        member.relationship = None
    await _forget(session, user)

    closed = {user.id}
    for home in homes:
        if await _someone_remains(session, home, but=user.id):
            continue
        closed.update(
            await session.scalars(
                select(HouseholdMember.user_id).where(HouseholdMember.household_id == home)
            )
        )
        await _delete_household(session, home)
    await _delete_unused(session, closed)
