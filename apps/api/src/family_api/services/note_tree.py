"""Where each page of a member is: inside which one, in what area, or in the trash.

`parent_id` is the truth. The block of a page in the text of its parent only shows it,
and both change in the same transaction. Every change here holds the member, so two at
once cannot make a circle.
"""

from collections.abc import Callable, Collection
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from family_api import note_document
from family_api.db.models.household import HouseholdMember
from family_api.db.models.notes import Note
from family_api.errors import DomainError, NotFoundError
from family_api.services.areas import check_area, lock_member

MAX_LEVELS = 20
TRASH_DAYS = 30


class PageInsideItselfError(DomainError):
    type_slug = "page_inside_itself"
    status = 422
    title = "Una página no puede quedar dentro de sí misma"


class TooManyLevelsError(DomainError):
    type_slug = "too_many_levels"
    status = 422
    title = "Llegaste al máximo de 20 páginas una dentro de otra"


@dataclass
class Leaf:
    id: UUID
    parent_id: UUID | None
    area_id: UUID | None
    position: int
    deleted_at: datetime | None


@dataclass
class Tree:
    """Every page of a member, without what they say."""

    leaves: dict[UUID, Leaf]
    inside: dict[UUID | None, list[Leaf]] = field(default_factory=dict)

    def __post_init__(self) -> None:
        for leaf in self.leaves.values():
            self.inside.setdefault(leaf.parent_id, []).append(leaf)

    def live(self, id: UUID) -> Leaf:
        leaf = self.leaves.get(id)
        if leaf is None or leaf.deleted_at is not None:
            raise NotFoundError
        return leaf

    def branch(self, top: Leaf, goes: Callable[[Leaf], bool] = lambda leaf: True) -> list[Leaf]:
        """The page and what is under it, without passing what does not go."""
        found = [top]
        for leaf in found:
            found.extend(child for child in self.inside.get(leaf.id, []) if goes(child))
        return found

    def together(self, top: Leaf) -> list[Leaf]:
        """What was deleted in the same action."""
        return self.branch(top, lambda leaf: leaf.deleted_at == top.deleted_at)

    def level(self, id: UUID | None) -> int:
        levels = 0
        while id is not None:
            levels, id = levels + 1, self.leaves[id].parent_id
        return levels

    def fits(self, parent_id: UUID | None, branch: Collection[Leaf]) -> bool:
        levels = {leaf.id: 1 for leaf in branch}
        for leaf in branch:
            if leaf.parent_id in levels:
                levels[leaf.id] = levels[leaf.parent_id] + 1
        return self.level(parent_id) + max(levels.values()) <= MAX_LEVELS

    def siblings(self, parent_id: UUID | None, area_id: UUID | None) -> list[Leaf]:
        """In their order, also the ones in the trash, which keep their place."""
        return sorted(
            (
                leaf for leaf in self.inside.get(parent_id, [])
                if parent_id is not None or leaf.area_id == area_id
            ),
            key=lambda leaf: (leaf.position, leaf.id),
        )

    def last(self, parent_id: UUID | None, area_id: UUID | None) -> int:
        places = [leaf.position for leaf in self.siblings(parent_id, area_id)]
        return max(places, default=-1) + 1


async def hold_tree(session: AsyncSession, member: HouseholdMember) -> Tree:
    """Nobody else changes it until this transaction ends."""
    await lock_member(session, member)
    rows = await session.execute(
        select(Note.id, Note.parent_id, Note.area_id, Note.position, Note.deleted_at)
        .where(Note.member_id == member.id)
    )
    return Tree({row.id: Leaf(*row) for row in rows})


async def _set(session: AsyncSession, leaves: Collection[Leaf], **values: Any) -> None:
    for leaf in leaves:
        for name, value in values.items():
            setattr(leaf, name, value)
    await session.execute(
        update(Note)
        .where(Note.id.in_([leaf.id for leaf in leaves]))
        .values(**values)
        .execution_options(synchronize_session=False)
    )


def write(note: Note, **written: Any) -> None:
    """A new version of a page. Never the same moment twice: it tells them apart."""
    for name, value in written.items():
        setattr(note, name, value)
    if "content" in written:
        note.content_text = note_document.text_of(note.content)
    note.edited_at = max(datetime.now(UTC), note.edited_at + timedelta(microseconds=1))


async def load(session: AsyncSession, id: UUID) -> Note:
    """As it is now, whatever the session had of it."""
    return (
        await session.scalars(
            select(Note).where(Note.id == id).execution_options(populate_existing=True)
        )
    ).one()


async def show_in_parent(
    session: AsyncSession, parent_id: UUID | None, page: UUID, *, after: UUID | None = None
) -> list[Note]:
    """Puts the block of a page in its parent. Answers the parent if it changed."""
    if parent_id is None:
        return []
    parent = await load(session, parent_id)
    content = note_document.with_page_block(parent.content, page, after)
    if content == parent.content:
        return []
    write(parent, content=content)
    await session.flush()
    return [parent]


async def hide_in_parent(
    session: AsyncSession, parent_id: UUID | None, page: UUID
) -> list[Note]:
    if parent_id is None:
        return []
    parent = await load(session, parent_id)
    if page not in note_document.page_blocks(parent.content):
        return []
    write(parent, content=note_document.without_page_blocks(parent.content, {page}))
    await session.flush()
    return [parent]


async def place(
    session: AsyncSession, member: HouseholdMember, tree: Tree,
    parent_id: UUID | None, area_id: UUID | None,
) -> UUID | None:
    """The area of what goes there, once it is known that both are theirs."""
    if parent_id is not None:
        return tree.live(parent_id).area_id
    if area_id is not None:
        await check_area(session, member, area_id)
    return area_id


async def _put_at(
    session: AsyncSession, tree: Tree, moved: Leaf, position: int | None
) -> None:
    """Counts only what is seen, and gives every sibling a place of its own."""
    others = [leaf for leaf in tree.siblings(moved.parent_id, moved.area_id) if leaf is not moved]
    seen = [at for at, leaf in enumerate(others) if leaf.deleted_at is None]
    at = len(others) if position is None or position >= len(seen) else seen[position]
    changed = []
    for new, leaf in enumerate([*others[:at], moved, *others[at:]]):
        if leaf.position != new:
            leaf.position = new
            changed.append({"id": leaf.id, "position": new})
    if changed:
        await session.execute(update(Note), changed)


async def move(
    session: AsyncSession, member: HouseholdMember, note_id: UUID,
    parent_id: UUID | None, area_id: UUID | None, position: int | None,
) -> tuple[Note, list[Note]]:
    tree = await hold_tree(session, member)
    moved = tree.live(note_id)
    area_id = await place(session, member, tree, parent_id, area_id)
    branch = tree.branch(moved)
    if parent_id in {leaf.id for leaf in branch}:
        raise PageInsideItselfError
    if not tree.fits(parent_id, [leaf for leaf in branch if leaf.deleted_at is None]):
        raise TooManyLevelsError
    before = moved.parent_id
    if before != parent_id:
        tree.inside[before].remove(moved)
        tree.inside.setdefault(parent_id, []).append(moved)
        await _set(session, [moved], parent_id=parent_id)
    if moved.area_id != area_id:
        # What is in the trash goes too: it comes back to where its parent is.
        await _set(session, branch, area_id=area_id)
    await _put_at(session, tree, moved, position)
    parents = [] if before == parent_id else [
        *await hide_in_parent(session, before, note_id),
        *await show_in_parent(session, parent_id, note_id),
    ]
    return await load(session, note_id), parents


async def to_trash(session: AsyncSession, tree: Tree, pages: Collection[UUID]) -> None:
    """With what is inside of them. Each call is an action of its own."""
    moments = [leaf.deleted_at for leaf in tree.leaves.values() if leaf.deleted_at]
    now = datetime.now(UTC)
    when = max([now, *(moment + timedelta(microseconds=1) for moment in moments)])
    for page in pages:
        branch = tree.branch(tree.live(page), lambda leaf: leaf.deleted_at is None)
        await _set(session, branch, deleted_at=when)


async def put_back(
    session: AsyncSession, tree: Tree, top: Leaf, *, in_its_parent: bool = False
) -> None:
    """What was deleted with it, where it was. Without its parent, at the top of its area."""
    branch = tree.together(top)
    parent = tree.leaves[top.parent_id] if top.parent_id else None
    fits = parent is not None and tree.fits(parent.id, branch)
    if in_its_parent and not fits:
        raise TooManyLevelsError
    await _set(session, branch, deleted_at=None)
    if parent is None or parent.deleted_at is not None or not fits:
        if parent is not None:
            last = tree.last(None, top.area_id)
            await _set(session, [top], parent_id=None, position=last)
    elif parent.area_id != top.area_id:
        await _set(session, branch, area_id=parent.area_id)


def _trashed(tree: Tree, note_id: UUID) -> Leaf:
    leaf = tree.leaves.get(note_id)
    if leaf is None or leaf.deleted_at is None:
        raise NotFoundError
    return leaf


async def delete_page(
    session: AsyncSession, member: HouseholdMember, note_id: UUID
) -> list[Note]:
    tree = await hold_tree(session, member)
    parent_id = tree.live(note_id).parent_id
    await to_trash(session, tree, [note_id])
    return await hide_in_parent(session, parent_id, note_id)


async def restore(
    session: AsyncSession, member: HouseholdMember, note_id: UUID
) -> tuple[Note, list[Note]]:
    tree = await hold_tree(session, member)
    top = _trashed(tree, note_id)
    await put_back(session, tree, top)
    parents = await show_in_parent(session, top.parent_id, note_id)
    return await load(session, note_id), parents


async def delete_forever(
    session: AsyncSession, member: HouseholdMember, note_id: UUID
) -> None:
    """Only what went in the same action. What was deleted before stays in the trash."""
    tree = await hold_tree(session, member)
    branch = tree.together(_trashed(tree, note_id))
    gone = {leaf.id for leaf in branch}
    apart = [
        child for leaf in branch for child in tree.inside.get(leaf.id, []) if child.id not in gone
    ]
    if apart:
        await _set(session, apart, parent_id=None)
    await session.execute(
        delete(Note).where(Note.id.in_(gone)).execution_options(synchronize_session=False)
    )


async def forget_old(session: AsyncSession, member: HouseholdMember) -> None:
    """Nothing runs by itself in the API, so the trash is emptied when it is looked at."""
    await session.execute(
        delete(Note)
        .where(
            Note.member_id == member.id,
            Note.deleted_at < func.now() - timedelta(days=TRASH_DAYS),
        )
        .execution_options(synchronize_session=False)
    )


@dataclass(frozen=True)
class TrashedNote:
    id: UUID
    title: str
    icon: str | None
    deleted_at: datetime
    pages_inside: int


async def list_trash(session: AsyncSession, member: HouseholdMember) -> list[TrashedNote]:
    """The last deleted first."""
    tree = await hold_tree(session, member)
    await forget_old(session, member)
    rows = await session.execute(
        select(Note.id, Note.title, Note.icon, Note.deleted_at)
        .where(Note.member_id == member.id, Note.deleted_at.is_not(None))
        .order_by(Note.deleted_at.desc(), Note.position, Note.id)
    )
    found = []
    for id, title, icon, deleted_at in rows:
        leaf = tree.leaves[id]
        assert deleted_at is not None
        parent = tree.leaves[leaf.parent_id] if leaf.parent_id else None
        if parent is None or parent.deleted_at != deleted_at:
            inside = len(tree.together(leaf)) - 1
            found.append(TrashedNote(id, title, icon, deleted_at, inside))
    return found
