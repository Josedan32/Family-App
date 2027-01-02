"""What a member writes in their pages. Always the caller's own.

Where each page is lives in `note_tree`.
"""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, Text, cast, func, literal, literal_column, or_, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from family_api import note_document
from family_api.db.models.household import HouseholdMember
from family_api.db.models.notes import Note
from family_api.errors import DomainError, NotFoundError
from family_api.ids import new_id
from family_api.services import note_tree
from family_api.services.note_text import around, fold, one_line

MAX_NOTES = 2_000
MAX_BYTES = 10 * 1024 * 1024

_EXCERPT = 160
# What is read around a find, wide enough to leave out a word cut in half.
_WINDOW = 400
_COPY = " (copia)"


class TooManyNotesError(DomainError):
    type_slug = "too_many_notes"
    status = 422
    title = "Llegaste al máximo de 2.000 páginas"


class NotesFullError(DomainError):
    type_slug = "notes_full"
    status = 422
    title = "Tus notas llegaron al máximo de espacio. Borra alguna para seguir escribiendo"


class PageNotInsideError(DomainError):
    type_slug = "page_not_inside"
    status = 422
    title = "Esa página no está dentro de esta"


class InvalidNoteContentError(DomainError):
    type_slug = "invalid_note_content"
    status = 422
    title = "Esta página tiene algo que no se puede guardar"


class NoteTooLongError(DomainError):
    type_slug = "note_too_long"
    status = 422
    title = "Esta página llegó al máximo de espacio. Pasa una parte a otra página"


class NoteChangedError(DomainError):
    type_slug = "note_changed"
    status = 409
    title = "Esta página cambió en otra pantalla"


@dataclass(frozen=True)
class NoteSummary:
    id: UUID
    title: str
    icon: str | None
    parent_id: UUID | None
    area_id: UUID | None
    position: int
    pinned: bool
    edited_at: datetime
    excerpt: str


_LISTED = (
    Note.id, Note.title, Note.icon, Note.parent_id, Note.area_id, Note.position, Note.pinned,
    Note.edited_at,
)


def _summary(row: Any, excerpt: str) -> NoteSummary:
    values: dict[str, Any] = {column.key: row[at] for at, column in enumerate(_LISTED)}
    return NoteSummary(**values, excerpt=excerpt)


def _folded(text: ColumnElement[str]) -> ColumnElement[str]:
    """Without accents or capitals, and with no extension: see `note_text.fold`."""
    apart = func.normalize(text, literal_column("NFD"))
    return func.lower(func.regexp_replace(apart, "[\u0300-\u036f]", "", "g"))


def _composed(text: InstrumentedAttribute[str]) -> ColumnElement[str]:
    """One letter, one character: a place found in the folded text is the same here."""
    return func.normalize(text, literal_column("NFC"))


def _as_read(text: ColumnElement[str]) -> ColumnElement[str]:
    """A phrase is found also when it goes on in the next line or cell."""
    return func.translate(text, "\u00a0\n\t", "   ")


async def list_notes(
    session: AsyncSession, member: HouseholdMember, query: str = ""
) -> list[NoteSummary]:
    """Every page in its place; in a search, first what has it in its title."""
    query = query.strip()
    if query:
        return await _search(session, member, query)
    rows = await session.execute(
        select(*_LISTED, func.left(Note.content_text, 2 * _EXCERPT))
        .where(Note.member_id == member.id, Note.deleted_at.is_(None))
        .order_by(Note.position, Note.id)
    )
    return [_summary(row, one_line(row[-1])[:_EXCERPT]) for row in rows]


async def _search(
    session: AsyncSession, member: HouseholdMember, query: str
) -> list[NoteSummary]:
    # `strpos` reads `%` and `_` as letters, unlike `LIKE`.
    text = _composed(Note.content_text)
    found = (
        select(
            *_LISTED, text.label("text"),
            func.strpos(_folded(_composed(Note.title)), fold(query)).label("in_title"),
            func.strpos(_folded(_as_read(text)), fold(query)).label("at"),
        )
        .where(Note.member_id == member.id, Note.deleted_at.is_(None))
        # So each text is folded once, however many times its columns are used.
        .offset(0)
        .subquery()
    )
    start = func.greatest(found.c.at - _WINDOW, 1)
    rows = await session.execute(
        select(
            *(found.c[column.key] for column in _LISTED),
            found.c.at, start, func.length(found.c.text),
            func.substr(found.c.text, start, 2 * _WINDOW),
        )
        .where(or_(found.c.in_title > 0, found.c.at > 0))
        .order_by((found.c.in_title > 0).desc(), found.c.edited_at.desc(), found.c.id.desc())
    )
    return [
        _summary(
            row,
            _piece(text, query, first > 1, first + 2 * _WINDOW <= length)
            if at else one_line(text)[:_EXCERPT],
        )
        for row in rows
        for at, first, length, text in [row[len(_LISTED) :]]
    ]


def _piece(text: str, query: str, cut_before: bool, cut_after: bool) -> str:
    if cut_before:
        # Half a word says nothing.
        text = text[text.find(" ", 0, _WINDOW // 2) + 1 :]
    return around(one_line(text), query, cut_before=cut_before, cut_after=cut_after)


async def _own_note(session: AsyncSession, member: HouseholdMember, note_id: UUID) -> Note:
    """What is in the trash is neither read nor written."""
    note: Note | None = await session.scalar(
        select(Note)
        .where(Note.id == note_id, Note.member_id == member.id, Note.deleted_at.is_(None))
        .execution_options(populate_existing=True)
    )
    if note is None:
        raise NotFoundError
    return note


async def get_note(session: AsyncSession, member: HouseholdMember, note_id: UUID) -> Note:
    return await _own_note(session, member, note_id)


async def _check_count(session: AsyncSession, member: HouseholdMember) -> None:
    count = await session.scalar(
        select(func.count()).select_from(Note).where(Note.member_id == member.id)
    )
    if (count or 0) >= MAX_NOTES:
        raise TooManyNotesError


def _check_content(content: dict[str, Any]) -> None:
    try:
        note_document.checked(content)
    except note_document.TooLongError as error:
        raise NoteTooLongError from error
    except ValueError as error:
        raise InvalidNoteContentError from error


def _size(content: Any) -> ColumnElement[int]:
    """As Postgres counts it."""
    return func.octet_length(cast(content, Text))


async def _check_space(
    session: AsyncSession, member: HouseholdMember, id: UUID, content: dict[str, Any]
) -> None:
    """With this content in that page. The trash is in it."""
    others = select(func.coalesce(func.sum(_size(Note.content)), 0)).where(
        Note.member_id == member.id, Note.id != id
    )
    size = await session.scalar(
        select(others.scalar_subquery() + _size(literal(content, JSONB)))
    )
    if (size or 0) > MAX_BYTES:
        raise NotesFullError


def _check_pages(
    tree: note_tree.Tree, note_id: UUID, content: dict[str, Any], before: dict[str, Any]
) -> tuple[set[UUID], set[UUID]]:
    """The blocks that are new and the ones that are gone.

    A block shows a page that is inside of this one; a mention, any page of theirs. A
    mention of a page deleted for good stays as it was.
    """
    now, then = set(note_document.page_blocks(content)), set(note_document.page_blocks(before))
    new = now - then
    if not new | (note_document.mentions(content) - note_document.mentions(before)) <= (
        tree.leaves.keys()
    ):
        raise NotFoundError
    if any(tree.leaves[page].parent_id != note_id for page in new):
        raise PageNotInsideError
    return new, then - now


async def create_note(
    session: AsyncSession, member: HouseholdMember, fields: dict[str, Any]
) -> tuple[Note, list[Note]]:
    _check_content(fields["content"])
    tree = await note_tree.hold_tree(session, member)
    id = fields.pop("id") or new_id()
    in_parent = fields.pop("block_in_parent")
    # The answer of the first call was lost on the way: this is the same page.
    existing: Note | None = await session.get(Note, id)
    if existing is not None:
        return await _own_note(session, member, id), []
    parent_id = fields["parent_id"]
    fields["area_id"] = await note_tree.place(
        session, member, tree, parent_id, fields["area_id"]
    )
    if tree.level(parent_id) >= note_tree.MAX_LEVELS:
        raise note_tree.TooManyLevelsError
    _check_pages(tree, id, fields["content"], note_document.empty())
    return await _add(session, member, tree, id, fields, shown=in_parent)


async def _add(
    session: AsyncSession, member: HouseholdMember, tree: note_tree.Tree, id: UUID,
    fields: dict[str, Any], *, shown: bool, after: UUID | None = None,
) -> tuple[Note, list[Note]]:
    await note_tree.forget_old(session, member)
    await _check_count(session, member)
    await _check_space(session, member, id, fields["content"])
    note = Note(
        id=id, household_id=member.household_id, member_id=member.id,
        position=tree.last(fields["parent_id"], fields["area_id"]),
        content_text=note_document.text_of(fields["content"]),
        edited_at=datetime.now(UTC), **fields,
    )
    session.add(note)
    await session.flush()
    parents = (
        await note_tree.show_in_parent(session, note.parent_id, id, after=after) if shown else []
    )
    return note, parents


async def duplicate_note(
    session: AsyncSession, member: HouseholdMember, note_id: UUID, id: UUID
) -> tuple[Note, list[Note]]:
    """Next to it and without the pages inside of it, which are not copied."""
    tree = await note_tree.hold_tree(session, member)
    original = await _own_note(session, member, note_id)
    if await session.get(Note, id) is not None:
        return await _own_note(session, member, id), []
    title = original.title
    copy, parents = await _add(
        session, member, tree, id,
        {
            "title": title[: 200 - len(_COPY)] + _COPY if title.strip() else title,
            "icon": original.icon,
            "content": note_document.without_page_blocks(original.content),
            "area_id": original.area_id, "parent_id": original.parent_id,
        },
        shown=True, after=note_id,
    )
    seen = [
        leaf.id for leaf in tree.siblings(original.parent_id, original.area_id)
        if leaf.deleted_at is None
    ]
    await note_tree.move(
        session, member, id, original.parent_id, original.area_id, seen.index(note_id) + 1
    )
    return await note_tree.load(session, copy.id), parents


async def update_note(
    session: AsyncSession, member: HouseholdMember, note_id: UUID, changes: dict[str, Any]
) -> Note:
    if "content" in changes:
        _check_content(changes["content"])
    tree = await note_tree.hold_tree(session, member)
    note = await _own_note(session, member, note_id)
    seen = changes.pop("edited_at", None)
    written = {name: changes[name] for name in ("title", "icon", "content") if name in changes}
    if written and seen != note.edited_at:
        raise NoteChangedError
    new = {name: value for name, value in written.items() if value != getattr(note, name)}
    if "content" in new:
        if len(str(new["content"])) > len(str(note.content)):
            await _check_space(session, member, note_id, new["content"])
        shown, hidden = _check_pages(tree, note_id, new["content"], note.content)
        back = [tree.leaves[page] for page in shown if tree.leaves[page].deleted_at]
        gone = [
            page for page in hidden
            if (leaf := tree.leaves.get(page))
            and leaf.parent_id == note_id and leaf.deleted_at is None
        ]
        for top in back:
            await note_tree.put_back(session, tree, top, in_its_parent=True)
        if gone:
            await note_tree.to_trash(session, tree, gone)
    if new:
        note_tree.write(note, **new)
    if "pinned" in changes:
        note.pinned = changes["pinned"]
    await session.flush()
    return note
