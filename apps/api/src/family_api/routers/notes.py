"""Notes, inside the personal hub: only the caller's own data.

Every route here must declare `HubMember` (docs/visibility-rules.md §5.5).
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.notes import Note
from family_api.db.session import get_session
from family_api.schemas.names import PRINTABLE
from family_api.schemas.notes import (
    CreateNoteRequest,
    DuplicateNoteRequest,
    MoveNoteRequest,
    NoteResponse,
    NoteSummaryResponse,
    NoteTreeChangeResponse,
    TrashedNoteResponse,
    UpdateNoteRequest,
)
from family_api.security.hub import HubMember
from family_api.services import note_tree
from family_api.services import notes as notes_service

router = APIRouter(prefix="/me/hub/notes", tags=["notes"])
SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _changed(note: Note | None, parents: list[Note]) -> NoteTreeChangeResponse:
    return NoteTreeChangeResponse.model_validate({"note": note, "parents": parents})


@router.get("")
async def list_notes(
    member: HubMember,
    session: SessionDep,
    q: Annotated[str, Query(max_length=200, pattern=PRINTABLE)] = "",
) -> list[NoteSummaryResponse]:
    notes = await notes_service.list_notes(session, member, q)
    return [NoteSummaryResponse.model_validate(note) for note in notes]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_note(
    body: CreateNoteRequest, member: HubMember, session: SessionDep
) -> NoteTreeChangeResponse:
    response = _changed(*await notes_service.create_note(session, member, body.model_dump()))
    await session.commit()
    return response


@router.get("/trash")
async def list_trash(member: HubMember, session: SessionDep) -> list[TrashedNoteResponse]:
    found = await note_tree.list_trash(session, member)
    response = [TrashedNoteResponse.model_validate(note) for note in found]
    # What was there for more than 30 days is gone.
    await session.commit()
    return response


@router.get("/{note_id}")
async def get_note(note_id: UUID, member: HubMember, session: SessionDep) -> NoteResponse:
    return NoteResponse.model_validate(await notes_service.get_note(session, member, note_id))


@router.patch("/{note_id}")
async def update_note(
    note_id: UUID, body: UpdateNoteRequest, member: HubMember, session: SessionDep
) -> NoteResponse:
    changes = body.model_dump(exclude_unset=True)
    updated = await notes_service.update_note(session, member, note_id, changes)
    response = NoteResponse.model_validate(updated)
    await session.commit()
    return response


@router.delete("/{note_id}")
async def delete_note(
    note_id: UUID, member: HubMember, session: SessionDep
) -> NoteTreeChangeResponse:
    response = _changed(None, await note_tree.delete_page(session, member, note_id))
    await session.commit()
    return response


@router.post("/{note_id}/move")
async def move_note(
    note_id: UUID, body: MoveNoteRequest, member: HubMember, session: SessionDep
) -> NoteTreeChangeResponse:
    response = _changed(
        *await note_tree.move(
            session, member, note_id, body.parent_id, body.area_id, body.position
        )
    )
    await session.commit()
    return response


@router.post("/{note_id}/duplicate", status_code=status.HTTP_201_CREATED)
async def duplicate_note(
    note_id: UUID, body: DuplicateNoteRequest, member: HubMember, session: SessionDep
) -> NoteTreeChangeResponse:
    response = _changed(*await notes_service.duplicate_note(session, member, note_id, body.id))
    await session.commit()
    return response


@router.post("/{note_id}/restore")
async def restore_note(
    note_id: UUID, member: HubMember, session: SessionDep
) -> NoteTreeChangeResponse:
    response = _changed(*await note_tree.restore(session, member, note_id))
    await session.commit()
    return response


@router.delete("/{note_id}/permanent", status_code=status.HTTP_204_NO_CONTENT)
async def delete_note_forever(note_id: UUID, member: HubMember, session: SessionDep) -> None:
    await note_tree.delete_forever(session, member, note_id)
    await session.commit()
