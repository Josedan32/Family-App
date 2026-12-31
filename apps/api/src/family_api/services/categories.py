from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.household import HouseholdMember
from family_api.db.models.seeded import Category
from family_api.errors import DomainError, ForbiddenRoleError, NotFoundError
from family_api.ids import new_id
from family_api.services.members import require_admin


class DuplicateCategoryError(DomainError):
    type_slug = "duplicate_category"
    status = 409
    title = "Ya existe una categoría con ese nombre"


class ArchivedDuplicateCategoryError(DuplicateCategoryError):
    """The name is taken by one that no list shows any more."""

    title = "Ya existe una categoría archivada con ese nombre"


class SystemCategoryError(DomainError):
    type_slug = "system_category"
    status = 409
    title = "De las categorías de la aplicación solo se puede cambiar el ícono"


async def list_categories(
    session: AsyncSession,
    member: HouseholdMember,
    kind: str | None = None,
    include_archived: bool = False,
) -> list[Category]:
    stmt = select(Category).where(Category.household_id == member.household_id)
    if kind is not None:
        stmt = stmt.where(Category.kind == kind)
    if not include_archived:
        stmt = stmt.where(Category.archived_at.is_(None))
    return list(await session.scalars(stmt.order_by(Category.name)))


async def _assert_name_free(
    session: AsyncSession, household_id: UUID, kind: str, name: str, but: UUID | None = None
) -> None:
    """ "comida" beside "Comida" is the same category twice for whoever reads it."""
    stmt = select(Category).where(
        Category.household_id == household_id,
        Category.kind == kind,
        func.lower(Category.name) == func.lower(name),
    )
    if but is not None:
        stmt = stmt.where(Category.id != but)
    taken = list(await session.scalars(stmt))
    if taken:
        raise (
            ArchivedDuplicateCategoryError
            if all(c.archived_at is not None for c in taken)
            else DuplicateCategoryError
        )


async def create_category(
    session: AsyncSession, member: HouseholdMember, kind: str, name: str, icon: str | None
) -> Category:
    if member.role == "guest":
        raise ForbiddenRoleError
    await _assert_name_free(session, member.household_id, kind, name)
    category = Category(
        id=new_id(), household_id=member.household_id,
        kind=kind, name=name, icon=icon, is_system=False,
    )
    try:
        async with session.begin_nested():
            session.add(category)
    except IntegrityError as exc:
        # Someone else took the name between the check and the write.
        raise DuplicateCategoryError from exc
    return category


async def _load_for_admin(
    session: AsyncSession, member: HouseholdMember, category_id: UUID
) -> Category:
    require_admin(member)
    category = await session.scalar(
        select(Category).where(
            Category.id == category_id, Category.household_id == member.household_id
        )
    )
    if category is None:
        raise NotFoundError
    return category


async def update_category(
    session: AsyncSession,
    member: HouseholdMember,
    category_id: UUID,
    name: str | None,
    icon: str | None,
) -> Category:
    category = await _load_for_admin(session, member, category_id)
    if name is not None:
        # Mirrored rows are filed by the name of a system category: only its
        # icon may change.
        if category.is_system:
            raise SystemCategoryError
        await _assert_name_free(session, member.household_id, category.kind, name, category.id)
    try:
        async with session.begin_nested():
            if name is not None:
                category.name = name
            if icon is not None:
                category.icon = icon
    except IntegrityError as exc:
        raise DuplicateCategoryError from exc
    return category


async def archive_category(
    session: AsyncSession, member: HouseholdMember, category_id: UUID
) -> None:
    """Archive, never delete. Historical records keep their category (FR-M2-02)."""
    category = await _load_for_admin(session, member, category_id)
    if category.is_system:
        raise SystemCategoryError
    if category.archived_at is None:
        category.archived_at = datetime.now(UTC)
    await session.flush()
