"""The notes of a member. Always the caller's own."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, delete, func, literal_column, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from family_api.db.models.household import HouseholdMember
from family_api.db.models.notes import Note
from family_api.errors import DomainError, NotFoundError
from family_api.ids import new_id
from family_api.services.areas import check_area, lock_member
from family_api.services.note_text import around, fold, plain

MAX_NOTES = 2_000
MAX_CHARACTERS = 5_000_000

_EXCERPT = 160
# Enough Markdown to fill an excerpt once its marks are gone.
_HEAD = 600
# What is read around a find, wide enough to clean it before cutting.
_WINDOW = 400
_SYNTAX = "*`\\~"


class EmptyNoteError(DomainError):
    type_slug = "empty_note"
    status = 422
    title = "Una nota necesita un título o un texto"


class TooManyNotesError(DomainError):
    type_slug = "too_many_notes"
    status = 422
    title = "Llegaste al máximo de 2.000 notas"


class NotesFullError(DomainError):
    type_slug = "notes_full"
    status = 422
    title = "Tus notas llegaron al máximo de espacio. Borra alguna para seguir escribiendo"


class NoteChangedError(DomainError):
    type_slug = "note_changed"
    status = 409
    title = "Esta nota cambió en otra pantalla"


@dataclass(frozen=True)
class NoteSummary:
    id: UUID
    title: str
    excerpt: str
    area_id: UUID | None
    group_name: str | None
    pinned: bool
    edited_at: datetime


_LISTED = (Note.id, Note.title, Note.area_id, Note.group_name, Note.pinned, Note.edited_at)


def _folded(text: ColumnElement[str]) -> ColumnElement[str]:
    """Without accents or capitals, and with no extension: see `note_text.fold`."""
    apart = func.normalize(text, literal_column("NFD"))
    return func.lower(func.regexp_replace(apart, "[\u0300-\u036f]", "", "g"))


def _composed(text: InstrumentedAttribute[str]) -> ColumnElement[str]:
    """One letter, one character: a place found in the folded text is the same here."""
    return func.normalize(text, literal_column("NFC"))


def _as_read(body: ColumnElement[str]) -> ColumnElement[str]:
    """Without the marks that would split a phrase, such as the bold of one word."""
    text = func.translate(body, f"\u00a0{_SYNTAX}", " ")
    for entity, letter in (("&nbsp;", " "), ("&lt;", "<"), ("&gt;", ">"), ("&amp;", "&")):
        text = func.replace(text, entity, letter)
    return text


async def list_notes(
    session: AsyncSession, member: HouseholdMember, query: str = ""
) -> list[NoteSummary]:
    """What was written last goes first; in a search, what has it in its title."""
    query = query.strip()
    if query:
        return await _search(session, member, query)
    rows = await session.execute(
        select(*_LISTED, func.left(Note.body, _HEAD))
        .where(Note.member_id == member.id)
        .order_by(Note.edited_at.desc(), Note.id.desc())
    )
    return [
        NoteSummary(
            id=id, title=title, excerpt=plain(head)[:_EXCERPT], area_id=area_id,
            group_name=group_name, pinned=pinned, edited_at=edited_at,
        )
        for id, title, area_id, group_name, pinned, edited_at, head in rows
    ]


async def _search(
    session: AsyncSession, member: HouseholdMember, query: str
) -> list[NoteSummary]:
    words = query.translate(str.maketrans("", "", _SYNTAX)).strip()
    # Someone looking for an asterisk alone gets the text as it was saved.
    body = _as_read(_composed(Note.body)) if words else _composed(Note.body)
    # `strpos` reads `%` and `_` as letters, unlike `LIKE`.
    in_title = func.strpos(_folded(_composed(Note.title)), fold(query))
    found = (
        select(
            *_LISTED, in_title.label("in_title"), body.label("text"),
            func.strpos(_folded(body), fold(words or query)).label("at"),
        )
        .where(Note.member_id == member.id)
        # So each text is folded once, however many times its columns are used.
        .offset(0)
        .subquery()
    )
    start = func.greatest(found.c.at - _WINDOW, 1)
    rows = await session.execute(
        select(
            found.c.id, found.c.title, found.c.area_id, found.c.group_name, found.c.pinned,
            found.c.edited_at, found.c.at, start, func.length(found.c.text),
            func.substr(found.c.text, start, 2 * _WINDOW),
        )
        .where(or_(found.c.in_title > 0, found.c.at > 0))
        .order_by((found.c.in_title > 0).desc(), found.c.edited_at.desc(), found.c.id.desc())
    )
    return [
        NoteSummary(
            id=id, title=title, area_id=area_id, group_name=group_name, pinned=pinned,
            edited_at=edited_at,
            excerpt=(
                _piece(text, words or query, first > 1, first + 2 * _WINDOW <= length)
                if at else plain(text)[:_EXCERPT]
            ),
        )
        for id, title, area_id, group_name, pinned, edited_at, at, first, length, text in rows
    ]


def _piece(text: str, query: str, cut_before: bool, cut_after: bool) -> str:
    if cut_before:
        # Half a word, or half a link, says nothing.
        text = text[text.find(" ", 0, _WINDOW // 2) + 1 :]
    return around(plain(text), query, cut_before=cut_before, cut_after=cut_after)


async def _own_note(
    session: AsyncSession, member: HouseholdMember, note_id: UUID, *, to_change: bool = False
) -> Note:
    found = select(Note).where(Note.id == note_id, Note.member_id == member.id)
    if to_change:
        found = found.with_for_update(key_share=True)
    note: Note | None = await session.scalar(found.execution_options(populate_existing=True))
    if note is None:
        raise NotFoundError
    return note


async def get_note(session: AsyncSession, member: HouseholdMember, note_id: UUID) -> Note:
    return await _own_note(session, member, note_id)


async def _check_space(
    session: AsyncSession, member: HouseholdMember, more: int, *, one_more: bool
) -> None:
    count, characters = (
        await session.execute(
            select(
                func.count(),
                func.coalesce(
                    func.sum(func.char_length(Note.title) + func.char_length(Note.body)), 0
                ),
            ).where(Note.member_id == member.id)
        )
    ).one()
    if one_more and count >= MAX_NOTES:
        raise TooManyNotesError
    if characters + more > MAX_CHARACTERS:
        raise NotesFullError


def _check_not_empty(title: str, body: str) -> None:
    if not title.strip() and not body.strip():
        raise EmptyNoteError


async def create_note(
    session: AsyncSession, member: HouseholdMember, fields: dict[str, Any]
) -> Note:
    _check_not_empty(fields["title"], fields["body"])
    await lock_member(session, member)
    id = fields.pop("id") or new_id()
    # The answer of the first call was lost on the way: this is the same note.
    existing: Note | None = await session.get(Note, id)
    if existing is not None:
        if existing.member_id != member.id:
            raise NotFoundError
        return existing
    if fields["area_id"] is not None:
        await check_area(session, member, fields["area_id"])
    size = len(fields["title"]) + len(fields["body"])
    await _check_space(session, member, size, one_more=True)
    note = Note(
        id=id, household_id=member.household_id, member_id=member.id,
        edited_at=datetime.now(UTC), **fields,
    )
    session.add(note)
    await session.flush()
    return note


async def update_note(
    session: AsyncSession, member: HouseholdMember, note_id: UUID, changes: dict[str, Any]
) -> Note:
    seen = changes.pop("edited_at", None)
    written = {name: changes[name] for name in ("title", "body") if name in changes}
    if written:
        await lock_member(session, member)
    note = await _own_note(session, member, note_id, to_change=True)
    if written:
        if seen != note.edited_at:
            raise NoteChangedError
        title, body = written.get("title", note.title), written.get("body", note.body)
        _check_not_empty(title, body)
        more = len(title) + len(body) - len(note.title) - len(note.body)
        if more > 0:
            await _check_space(session, member, more, one_more=False)
        if (title, body) != (note.title, note.body):
            # Never the same twice: it is what tells one version from another.
            note.edited_at = max(datetime.now(UTC), note.edited_at + timedelta(microseconds=1))
    if changes.get("area_id") is not None:
        await check_area(session, member, changes["area_id"])
    for field, value in changes.items():
        setattr(note, field, value)
    await session.flush()
    return note


async def delete_note(session: AsyncSession, member: HouseholdMember, note_id: UUID) -> None:
    deleted = await session.scalar(
        delete(Note)
        .where(Note.id == note_id, Note.member_id == member.id)
        .returning(Note.id)
    )
    if deleted is None:
        raise NotFoundError
