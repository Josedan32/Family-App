"""Notes and the areas that order them. Private to each member."""

from datetime import datetime
from typing import Any
from uuid import uuid4

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from family_api.db.models.areas import Area
from family_api.db.models.household import HouseholdMember
from family_api.db.models.notes import Note
from family_api.ids import new_id
from family_api.services import areas as areas_service
from family_api.services import notes as notes_service

from .test_personal_hub_access import _joined, _register, set_hub_access

AREAS = "/api/v1/me/hub/areas"
NOTES = "/api/v1/me/hub/notes"
Headers = dict[str, str]


@pytest_asyncio.fixture
async def daniel(client: AsyncClient) -> Headers:
    headers = await _register(client, "Daniel")
    await client.post("/api/v1/households", json={"name": "Hogar"}, headers=headers)
    return headers


@pytest_asyncio.fixture
async def ana(client: AsyncClient, daniel: Headers) -> Headers:
    return await _joined(client, daniel, "Ana", "admin")


async def _area(client: AsyncClient, headers: Headers, **body: Any) -> dict[str, Any]:
    created = await client.post(
        AREAS, json={"name": "Universidad", "icon": "graduation-cap", **body}, headers=headers
    )
    assert created.status_code == 201, created.text
    return created.json()


async def _post(client: AsyncClient, headers: Headers, **body: Any) -> Any:
    return await client.post(NOTES, json=body, headers=headers)


async def _note(client: AsyncClient, headers: Headers, **body: Any) -> dict[str, Any]:
    created = await _post(client, headers, **{"title": "Redes", **body})
    assert created.status_code == 201, created.text
    return created.json()


async def _patch(client: AsyncClient, headers: Headers, note_id: str, **body: Any) -> Any:
    return await client.patch(f"{NOTES}/{note_id}", json=body, headers=headers)


async def _write(client: AsyncClient, headers: Headers, note: dict[str, Any], **body: Any) -> Any:
    return await _patch(client, headers, note["id"], edited_at=note["edited_at"], **body)


async def _get(client: AsyncClient, headers: Headers, path: str, **params: Any) -> Any:
    found = await client.get(path, params=params, headers=headers)
    assert found.status_code == 200, found.text
    return found.json()


async def _titles(client: AsyncClient, headers: Headers, q: str) -> list[str]:
    return [note["title"] for note in await _get(client, headers, NOTES, q=q)]


@pytest.mark.asyncio
async def test_an_area_is_created_changed_and_deleted(client, daniel) -> None:
    first = await _area(client, daniel, name="  Universidad ")
    second = await _area(client, daniel, name="Trabajo", icon="briefcase")
    assert first == {"id": first["id"], "name": "Universidad", "icon": "graduation-cap"}
    assert await _get(client, daniel, AREAS) == [first, second]

    one = f"{AREAS}/{first['id']}"
    edited = await client.patch(one, json={"name": "Estudio"}, headers=daniel)
    assert edited.json() == {**first, "name": "Estudio"}
    for status in (204, 404):
        assert (await client.delete(one, headers=daniel)).status_code == status
    assert await _get(client, daniel, AREAS) == [second]


@pytest.mark.asyncio
@pytest.mark.parametrize("body", [
    {"name": ""}, {"name": "   "}, {"name": "x" * 61}, {"name": None}, {"name": "a\x00"},
    {"icon": ""}, {"icon": "x" * 31}, {"icon": "no vale"}, {"icon": None},
])
async def test_an_area_that_does_not_make_sense_is_refused(client, daniel, body) -> None:
    mine = await _area(client, daniel)
    sent = {"name": "Otra", "icon": "user", **body}
    assert (await client.post(AREAS, json=sent, headers=daniel)).status_code == 422
    edited = await client.patch(f"{AREAS}/{mine['id']}", json=body, headers=daniel)
    assert edited.status_code == 422
    assert await _get(client, daniel, AREAS) == [mine]


@pytest.mark.asyncio
async def test_a_note_comes_back_whole_and_the_list_brings_a_piece(client, daniel) -> None:
    area = await _area(client, daniel)
    body = (
        "# Las capas\n\n1. Física: **cables**\n2. [Guía](https://curso.example/redes)\n\n"
        + "x" * 900
    )

    note = await _note(
        client, daniel, body=body, area_id=area["id"], group_name=" Semestre 5 ", pinned=True
    )

    assert note == {
        "id": note["id"], "title": "Redes", "body": body, "area_id": area["id"],
        "group_name": "Semestre 5", "pinned": True, "edited_at": note["edited_at"],
    }
    assert await _get(client, daniel, f"{NOTES}/{note['id']}") == note
    [listed] = await _get(client, daniel, NOTES)
    assert listed.pop("excerpt").startswith("Las capas. Física: cables. Guía. xxx")
    assert listed == {key: value for key, value in note.items() if key != "body"}


@pytest.mark.asyncio
async def test_what_was_written_last_goes_first(client, daniel) -> None:
    first, second = await _note(client, daniel, title="a"), await _note(client, daniel, title="b")
    assert [n["id"] for n in await _get(client, daniel, NOTES)] == [second["id"], first["id"]]
    await _write(client, daniel, first, title="c")
    assert [n["id"] for n in await _get(client, daniel, NOTES)] == [first["id"], second["id"]]


@pytest.mark.asyncio
@pytest.mark.parametrize("body", [
    {}, {"title": "", "body": ""}, {"title": "  ", "body": " \n\n "}, {"title": "x" * 201},
    {"title": "a", "body": "x" * 100_001}, {"title": None, "body": "a"}, {"body": None},
    {"title": "a\x00"}, {"body": "a\x00"}, {"title": "a", "group_name": " "},
    {"title": "a", "group_name": "x" * 61}, {"title": "a", "pinned": None},
])
async def test_a_note_that_does_not_make_sense_is_refused(client, daniel, body) -> None:
    assert (await _post(client, daniel, **body)).status_code == 422
    assert await _get(client, daniel, NOTES) == []


@pytest.mark.asyncio
async def test_a_note_is_never_left_empty(client, daniel) -> None:
    note = await _note(client, daniel, body="algo")
    untitled = (await _write(client, daniel, note, title="")).json()
    assert untitled["title"] == ""
    refused = await _write(client, daniel, untitled, body=" \n")
    assert (refused.status_code, refused.json()["type"]) == (422, "empty_note")
    assert (await _get(client, daniel, f"{NOTES}/{note['id']}"))["body"] == "algo"


@pytest.mark.asyncio
async def test_only_writing_changes_when_it_was_edited(client, daniel) -> None:
    area = await _area(client, daniel)
    note = await _note(client, daniel, body="algo", group_name="Uno")

    moved = (await _patch(
        client, daniel, note["id"], area_id=area["id"], group_name=None, pinned=True
    )).json()
    assert moved == {**note, "area_id": area["id"], "group_name": None, "pinned": True}
    # The same words again are not an edit.
    same = (await _write(client, daniel, note, title="Redes", body="algo")).json()
    assert same == moved

    written = (await _write(client, daniel, note, body="algo más")).json()
    assert datetime.fromisoformat(written["edited_at"]) > datetime.fromisoformat(note["edited_at"])
    assert written["body"] == "algo más"


@pytest.mark.asyncio
async def test_writing_over_what_another_screen_wrote_is_refused(client, daniel) -> None:
    note = await _note(client, daniel, body="uno")
    first = (await _write(client, daniel, note, body="dos")).json()

    refused = await _write(client, daniel, note, body="tres", pinned=True)

    assert (refused.status_code, refused.json()["type"]) == (409, "note_changed")
    assert await _get(client, daniel, f"{NOTES}/{note['id']}") == first
    # Without saying which one the screen had, it is not even tried.
    assert (await _patch(client, daniel, note["id"], body="tres")).status_code == 422
    assert (await _write(client, daniel, first, body="tres")).status_code == 200


@pytest.mark.asyncio
async def test_a_call_sent_twice_creates_one_note(client, daniel, ana) -> None:
    id = str(uuid4())
    note = await _note(client, daniel, id=id, body="H")
    assert note["id"] == id
    assert await _note(client, daniel, id=id, body="Hola") == note
    assert len(await _get(client, daniel, NOTES)) == 1
    assert (await _post(client, ana, id=id, title="x")).status_code == 404


@pytest.mark.asyncio
async def test_deleting_an_area_keeps_its_notes(client, daniel) -> None:
    gone, kept = await _area(client, daniel), await _area(client, daniel, name="Trabajo")
    note = await _note(client, daniel, area_id=gone["id"], group_name="Semestre 5")
    other = await _note(client, daniel, area_id=kept["id"], group_name="Equipo")

    assert (await client.delete(f"{AREAS}/{gone['id']}", headers=daniel)).status_code == 204

    freed = {**note, "area_id": None, "group_name": None}
    assert await _get(client, daniel, f"{NOTES}/{note['id']}") == freed
    assert await _get(client, daniel, f"{NOTES}/{other['id']}") == other


@pytest.mark.asyncio
async def test_a_note_is_deleted_once(client, daniel) -> None:
    gone, kept = await _note(client, daniel), await _note(client, daniel)
    for status in (204, 404):
        answer = await client.delete(f"{NOTES}/{gone['id']}", headers=daniel)
        assert answer.status_code == status
    assert [note["id"] for note in await _get(client, daniel, NOTES)] == [kept["id"]]


@pytest.mark.asyncio
async def test_search_ignores_accents_and_capitals(client, daniel) -> None:
    await _note(client, daniel, title="Redes", body="Antes de todo, la Guía del curso")
    await _note(client, daniel, title="AÑO NUEVO", body="Fiesta")
    await _note(client, daniel, title="Decompuesta", body="Gui\u0301a")

    assert await _titles(client, daniel, "guia") == ["Decompuesta", "Redes"]
    assert await _titles(client, daniel, "GUÍA") == ["Decompuesta", "Redes"]
    assert await _titles(client, daniel, "año") == ["AÑO NUEVO"]
    assert await _titles(client, daniel, "ano nuevo") == ["AÑO NUEVO"]
    assert await _titles(client, daniel, "nada de eso") == []


@pytest.mark.asyncio
async def test_what_sql_reads_as_anything_is_only_a_letter_here(client, daniel) -> None:
    await _note(client, daniel, title="Descuento", body="Queda en 50% hoy")
    await _note(client, daniel, title="Variable", body="mi\\_nombre y C:\\\\dir")
    await _note(client, daniel, title="Otra", body="Sin nada raro")

    assert await _titles(client, daniel, "%") == ["Descuento"]
    assert await _titles(client, daniel, "_") == ["Variable"]
    assert await _titles(client, daniel, "mi_nombre") == ["Variable"]
    assert await _titles(client, daniel, "C:\\dir") == ["Variable"]
    assert await _titles(client, daniel, "'; drop table notes; --") == []


@pytest.mark.asyncio
async def test_search_reads_the_note_as_it_is_seen(client, daniel) -> None:
    await _note(client, daniel, title="Media", body="La **media** aritmética, `a &lt; b` y R&amp;D")
    for q in ("la media aritm", "a < b", "R&D"):
        assert await _titles(client, daniel, q) == ["Media"], q
    assert await _titles(client, daniel, "*") == ["Media"]


@pytest.mark.asyncio
async def test_search_brings_the_piece_where_it_appears(client, daniel) -> None:
    far = "palabra " * 3000 + "aquí está la **Guía** del [curso](https://x.example) " + "fin " * 900
    await _note(client, daniel, title="Larga", body=far)
    await _note(client, daniel, title="Guía de la casa", body="Empieza así. " + "más " * 200)

    by_title, by_body = await _get(client, daniel, NOTES, q="guia")

    assert by_title["excerpt"].startswith("Empieza así.")
    assert "está la Guía del curso fin" in by_body["excerpt"]
    assert by_body["excerpt"].startswith("…") and by_body["excerpt"].endswith("…")
    assert len(by_body["excerpt"]) < 220


@pytest.mark.asyncio
async def test_a_search_of_spaces_or_too_long(client, daniel) -> None:
    await _note(client, daniel)
    assert await _titles(client, daniel, "  ") == ["Redes"]
    for q in ("x" * 201, "a\x00"):
        assert (await client.get(NOTES, params={"q": q}, headers=daniel)).status_code == 422


@pytest.mark.asyncio
async def test_no_role_opens_what_another_member_keeps(client, daniel, ana) -> None:
    # Both are administrators.
    area, theirs = await _area(client, daniel), await _area(client, ana, name="De Ana")
    note = await _note(client, daniel, body="secreto", area_id=area["id"])
    own = await _note(client, ana, title="De Ana")

    assert await _get(client, ana, AREAS) == [theirs]
    assert [n["id"] for n in await _get(client, ana, NOTES)] == [own["id"]]
    assert await _get(client, ana, NOTES, q="secreto") == []
    for area_id, note_id in ((area["id"], note["id"]), (str(uuid4()), str(uuid4()))):
        for answer in (
            await client.patch(f"{AREAS}/{area_id}", json={"name": "x"}, headers=ana),
            await client.delete(f"{AREAS}/{area_id}", headers=ana),
            await client.get(f"{NOTES}/{note_id}", headers=ana),
            await _patch(client, ana, note_id, pinned=True),
            await _patch(client, ana, note_id, title="x", edited_at=note["edited_at"]),
            await client.delete(f"{NOTES}/{note_id}", headers=ana),
            # Nor putting a note of their own in it.
            await _post(client, ana, title="x", area_id=area_id),
            await _patch(client, ana, own["id"], area_id=area_id),
        ):
            assert (answer.status_code, answer.json()["type"]) == (404, "not_found")
    assert await _get(client, daniel, f"{NOTES}/{note['id']}") == note
    assert await _get(client, daniel, AREAS) == [area]
    assert await _get(client, ana, f"{NOTES}/{own['id']}") == own


@pytest.mark.asyncio
async def test_a_closed_hub_closes_every_route(client, daniel, db_session) -> None:
    area, note = await _area(client, daniel), await _note(client, daniel)
    await set_hub_access(db_session, "daniel@example.com", False)

    assert [
        (await client.get(AREAS, headers=daniel)).status_code,
        (await client.post(AREAS, json={"name": "x", "icon": "x"}, headers=daniel)).status_code,
        (
            await client.patch(f"{AREAS}/{area['id']}", json={"name": "x"}, headers=daniel)
        ).status_code,
        (await client.delete(f"{AREAS}/{area['id']}", headers=daniel)).status_code,
        (await client.get(NOTES, headers=daniel)).status_code,
        (await _post(client, daniel, title="x")).status_code,
        (await client.get(f"{NOTES}/{note['id']}", headers=daniel)).status_code,
        (await _patch(client, daniel, note["id"], pinned=True)).status_code,
        (await client.delete(f"{NOTES}/{note['id']}", headers=daniel)).status_code,
    ] == [404] * 9


@pytest.mark.asyncio
async def test_there_is_a_limit_of_areas_notes_and_letters(
    client, daniel, ana, monkeypatch
) -> None:
    assert areas_service.MAX_AREAS == 50
    assert (notes_service.MAX_NOTES, notes_service.MAX_CHARACTERS) == (2_000, 5_000_000)
    monkeypatch.setattr(areas_service, "MAX_AREAS", 1)
    monkeypatch.setattr(notes_service, "MAX_NOTES", 2)
    monkeypatch.setattr(notes_service, "MAX_CHARACTERS", 20)
    await _area(client, ana)
    await _note(client, ana, title="a" * 20)

    await _area(client, daniel)
    sent = {"name": "x", "icon": "user"}
    refused = await client.post(AREAS, json=sent, headers=daniel)
    assert (refused.status_code, refused.json()["type"]) == (422, "too_many_areas")

    first = await _note(client, daniel, title="12345", body="12345")
    refused = await _post(client, daniel, title="x" * 11)
    assert (refused.status_code, refused.json()["type"]) == (422, "notes_full")
    await _note(client, daniel, title="1234567890")
    refused = await _write(client, daniel, first, body="123456")
    assert (refused.status_code, refused.json()["type"]) == (422, "notes_full")
    # Full, it can still be made shorter, moved and pinned.
    shorter = await _write(client, daniel, first, body="1234")
    assert shorter.status_code == 200
    assert (await _patch(client, daniel, first["id"], pinned=True)).status_code == 200
    refused = await _post(client, daniel, title="x")
    assert (refused.status_code, refused.json()["type"]) == (422, "too_many_notes")


@pytest.mark.asyncio
@pytest.mark.parametrize(("model", "fields", "constraint"), [
    (Area, {"name": " "}, "ck_area_name"),
    (Note, {"title": " ", "body": " "}, "ck_note_not_empty"),
    (Note, {"group_name": " "}, "ck_note_group"),
    (Note, {"body": "x" * 100_001}, "ck_note_body"),
])
async def test_the_database_holds_the_rules_too(
    client, daniel, db_session: AsyncSession, model, fields, constraint
) -> None:
    member = (await db_session.scalars(select(HouseholdMember))).one()
    own = {"id": new_id(), "household_id": member.household_id, "member_id": member.id}
    rest = {"name": "x", "icon": "x", "position": 0} if model is Area else {"title": "x"}

    with pytest.raises(IntegrityError, match=constraint):
        async with db_session.begin_nested():
            db_session.add(model(**own, **{**rest, **fields}))


@pytest.mark.asyncio
async def test_they_go_with_the_member(client, daniel, db_session: AsyncSession) -> None:
    await _note(client, daniel, area_id=(await _area(client, daniel))["id"])
    member_id = await db_session.scalar(select(HouseholdMember.id))

    await db_session.execute(delete(HouseholdMember).where(HouseholdMember.id == member_id))

    for model in (Area, Note):
        assert await db_session.scalar(select(func.count()).select_from(model)) == 0
