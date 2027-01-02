"""Pages inside pages, and the areas that order them. Private to each member."""

import asyncio
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from family_api import note_document
from family_api.config import get_settings
from family_api.db.models.areas import Area
from family_api.db.models.household import Household, HouseholdMember
from family_api.db.models.notes import Note
from family_api.db.models.user import User
from family_api.db.session import engine_for, session_factory_for
from family_api.errors import DomainError
from family_api.ids import new_id
from family_api.services import areas as areas_service
from family_api.services import note_tree
from family_api.services import notes as notes_service
from family_api.services.households import create_household
from tests.note_samples import (
    Json,
    details,
    doc,
    everything,
    mention,
    node,
    p,
    page,
    row,
)

from .locks import until_waiting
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


async def _area(client: AsyncClient, headers: Headers, **body: Any) -> Json:
    created = await client.post(
        AREAS, json={"name": "Universidad", "icon": "graduation-cap", **body}, headers=headers
    )
    assert created.status_code == 201, created.text
    return created.json()


async def _post(client: AsyncClient, headers: Headers, path: str = "", **body: Any) -> Any:
    return await client.post(f"{NOTES}{path}", json=body, headers=headers)


async def _done(client: AsyncClient, headers: Headers, path: str, **body: Any) -> Json:
    answer = await _post(client, headers, path, **body)
    assert answer.is_success, answer.text
    return answer.json()


async def _note(client: AsyncClient, headers: Headers, title: str = "Redes", **body: Any) -> Json:
    return (await _done(client, headers, "", title=title, **body))["note"]


async def _patch(client: AsyncClient, headers: Headers, note_id: str, **body: Any) -> Any:
    return await client.patch(f"{NOTES}/{note_id}", json=body, headers=headers)


async def _write(client: AsyncClient, headers: Headers, note: Json, **body: Any) -> Any:
    return await _patch(client, headers, note["id"], edited_at=note["edited_at"], **body)


async def _get(client: AsyncClient, headers: Headers, path: str, **params: Any) -> Any:
    found = await client.get(path, params=params, headers=headers)
    assert found.status_code == 200, found.text
    return found.json()


async def _read(client: AsyncClient, headers: Headers, note: Json) -> Json:
    return await _get(client, headers, f"{NOTES}/{note['id']}")


async def _delete(client: AsyncClient, headers: Headers, note: Json) -> Json:
    answer = await client.delete(f"{NOTES}/{note['id']}", headers=headers)
    assert answer.status_code == 200, answer.text
    return answer.json()


async def _titles(client: AsyncClient, headers: Headers, q: str) -> list[str]:
    return [note["title"] for note in await _get(client, headers, NOTES, q=q)]


async def _tree(client: AsyncClient, headers: Headers) -> dict[str, Any]:
    """Each title with what is inside of it, in order."""
    pages = await _get(client, headers, NOTES)

    def inside(parent: str | None) -> dict[str, Any]:
        return {n["title"]: inside(n["id"]) for n in pages if n["parent_id"] == parent}

    return inside(None)


async def _trash(client: AsyncClient, headers: Headers) -> list[tuple[str, int]]:
    found = await _get(client, headers, f"{NOTES}/trash")
    return [(note["title"], note["pages_inside"]) for note in found]


async def _branch(client: AsyncClient, headers: Headers, *titles: str, **body: Any) -> list[Json]:
    """Pages one inside another."""
    found: list[Json] = []
    for title in titles:
        place = {"parent_id": found[-1]["id"]} if found else body
        found.append(await _note(client, headers, title, **place))
    return [await _read(client, headers, note) for note in found]


def _refused(answer: Any, status: int, slug: str) -> None:
    assert (answer.status_code, answer.json()["type"]) == (status, slug), answer.text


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


# --- What a page says -------------------------------------------------------


@pytest.mark.asyncio
async def test_a_page_comes_back_whole_and_the_tree_brings_a_piece(client, daniel) -> None:
    area = await _area(client, daniel)
    note = await _note(
        client, daniel, content=everything(), area_id=area["id"], icon="globe", pinned=True
    )
    assert note == {
        "id": note["id"], "title": "Redes", "icon": "globe", "content": everything(),
        "parent_id": None, "area_id": area["id"], "position": 0, "pinned": True,
        "edited_at": note["edited_at"],
    }
    assert await _read(client, daniel, note) == note
    [listed] = await _get(client, daniel, NOTES)
    assert listed.pop("excerpt").startswith("Título 1. Título 2. Título 3. Fondo gray.")
    assert listed == {key: value for key, value in note.items() if key != "content"}


@pytest.mark.asyncio
async def test_a_page_can_be_empty(client, daniel) -> None:
    note = (await _done(client, daniel, ""))["note"]
    assert (note["title"], note["icon"], note["content"]) == ("", None, doc())
    written = (await _write(client, daniel, note, title="x", content=doc("y"))).json()
    emptied = await _write(client, daniel, written, title="", content=doc())
    assert (emptied.json()["title"], emptied.json()["content"]) == ("", doc())


@pytest.mark.asyncio
@pytest.mark.parametrize("body", [
    {"title": "x" * 201}, {"title": None}, {"title": "a\x00"}, {"pinned": None},
    {"icon": "x" * 31}, {"icon": "<svg>"}, {"content": None}, {"content": {}},
    {"content": doc(node("iframe", src="https://x.example"))},
    {"content": doc(p({"type": "text", "text": "x", "marks": [
        {"type": "link", "attrs": {"href": "javascript:alert(1)"}}]}))},
    {"content": doc("x" * (note_document.MAX_BYTES + 1))},
], ids=lambda body: str(body)[:50].encode("ascii", "replace").decode())
async def test_what_does_not_make_sense_is_refused(client, daniel, body) -> None:
    note = await _note(client, daniel)
    assert (await _post(client, daniel, **body)).status_code == 422
    assert (await _write(client, daniel, note, **body)).status_code == 422
    assert [n["id"] for n in await _get(client, daniel, NOTES)] == [note["id"]]
    assert await _read(client, daniel, note) == note


@pytest.mark.asyncio
async def test_what_no_json_should_bring_is_refused(client, daniel) -> None:
    deep = '{"type":"blockquote","content":[' * 500 + '{"type":"paragraph"}' + "]}" * 500
    whole = '{"content":{"type":"doc","attrs":{"version":1},"content":[%s]}}'
    headers = {**daniel, "Content-Type": "application/json"}
    for block in (
        deep, '{"type":"image"}',
        '{"type":"paragraph","content":[{"type":"text","text":"\\ud800"}]}',
        '{"type":"heading","attrs":{"level":NaN}}', '{"type":"heading","attrs":{"level":1e999}}',
    ):
        answer = await client.post(NOTES, content=whole % block, headers=headers)
        _refused(answer, 422, "invalid_note_content")
    assert await _get(client, daniel, NOTES) == []


@pytest.mark.asyncio
async def test_a_page_of_500_kb_is_kept(client, daniel) -> None:
    content = doc(*("x" * 1_000 for _ in range(480)))
    note = await _note(client, daniel, content=content)
    assert note["content"] == content
    longer = doc("x" * (note_document.MAX_BYTES + 1))
    _refused(await _write(client, daniel, note, content=longer), 422, "note_too_long")


@pytest.mark.asyncio
async def test_only_writing_changes_when_it_was_edited(client, daniel) -> None:
    note = await _note(client, daniel, content=doc("algo"), icon="globe")
    pinned = (await _patch(client, daniel, note["id"], pinned=True)).json()
    assert pinned == {**note, "pinned": True}
    area = await _area(client, daniel)
    moved = (await _done(client, daniel, f"/{note['id']}/move", area_id=area["id"]))["note"]
    assert moved == {**pinned, "area_id": area["id"]}
    # The same words again are not an edit.
    same = await _write(client, daniel, note, title="Redes", icon="globe", content=doc("algo"))
    assert same.json() == moved

    before = moved
    for change in ({"title": "Otra"}, {"icon": None}, {"content": doc("algo más")}):
        after = (await _write(client, daniel, before, **change)).json()
        assert after == {**before, **change, "edited_at": after["edited_at"]}
        assert datetime.fromisoformat(after["edited_at"]) > datetime.fromisoformat(
            before["edited_at"]
        )
        before = after


@pytest.mark.asyncio
async def test_writing_over_what_another_screen_wrote_is_refused(client, daniel) -> None:
    note = await _note(client, daniel, content=doc("uno"))
    first = (await _write(client, daniel, note, content=doc("dos"))).json()

    _refused(
        await _write(client, daniel, note, content=doc("tres"), pinned=True), 409, "note_changed"
    )
    assert await _read(client, daniel, note) == first
    # Without saying which one the screen had, it is not even tried.
    for change in ({"content": doc("tres")}, {"icon": None}):
        assert (await _patch(client, daniel, note["id"], **change)).status_code == 422
    assert (await _write(client, daniel, first, content=doc("tres"))).status_code == 200


@pytest.mark.asyncio
async def test_a_call_sent_twice_creates_one_page(client, daniel, ana) -> None:
    id = str(uuid4())
    note = await _note(client, daniel, id=id, content=doc("H"))
    assert note["id"] == id
    assert await _note(client, daniel, id=id, content=doc("Hola")) == note
    assert len(await _get(client, daniel, NOTES)) == 1
    _refused(await _post(client, ana, id=id, title="x"), 404, "not_found")


# --- The tree ----------------------------------------------------------------


@pytest.mark.asyncio
async def test_a_page_inside_another_shows_in_its_text(client, daniel) -> None:
    area = await _area(client, daniel)
    parent = await _note(client, daniel, "Semestre 5", area_id=area["id"], content=doc("Hola"))
    answer = await _done(client, daniel, "", title="Redes", parent_id=parent["id"])
    child = answer["note"]
    assert (child["parent_id"], child["area_id"]) == (parent["id"], area["id"])
    [changed] = answer["parents"]
    assert changed["content"] == doc("Hola", page(child["id"]))
    assert changed["edited_at"] > parent["edited_at"]
    assert await _read(client, daniel, parent) == changed

    # The screen that writes the block itself says so.
    quiet = await _done(
        client, daniel, "", title="Otra", parent_id=parent["id"], block_in_parent=False
    )
    assert quiet["parents"] == []
    assert await _read(client, daniel, parent) == changed
    assert await _tree(client, daniel) == {"Semestre 5": {"Redes": {}, "Otra": {}}}


@pytest.mark.asyncio
async def test_a_branch_moves_whole_and_its_blocks_follow(client, daniel) -> None:
    study, work = await _area(client, daniel), await _area(client, daniel, name="Trabajo")
    top, child, _ = await _branch(client, daniel, "5", "Redes", "Lab", area_id=study["id"])
    other = await _note(client, daniel, "Equipo", area_id=work["id"])

    answer = await _done(client, daniel, f"/{child['id']}/move", parent_id=other["id"])

    assert await _tree(client, daniel) == {"5": {}, "Equipo": {"Redes": {"Lab": {}}}}
    areas = {n["title"]: n["area_id"] for n in await _get(client, daniel, NOTES)}
    assert areas == {"5": study["id"], **dict.fromkeys(("Equipo", "Redes", "Lab"), work["id"])}
    assert [(n["id"], n["content"]) for n in answer["parents"]] == [
        (top["id"], doc()), (other["id"], doc(page(child["id"]))),
    ]
    # The version in the answer is the one to write over.
    written = await _write(
        client, daniel, answer["parents"][0], content=doc("Sigo escribiendo")
    )
    assert written.status_code == 200

    loose = await _done(client, daniel, f"/{child['id']}/move")
    assert (loose["note"]["parent_id"], loose["note"]["area_id"]) == (None, None)
    assert [n["content"] for n in loose["parents"]] == [doc()]


@pytest.mark.asyncio
async def test_pages_keep_the_order_they_are_given(client, daniel) -> None:
    notes = [await _note(client, daniel, title) for title in "abcd"]
    await _delete(client, daniel, notes[1])

    async def order(at: int, position: int | None) -> str:
        await _done(client, daniel, f"/{notes[at]['id']}/move", position=position)
        return "".join(await _tree(client, daniel))

    assert await order(3, 0) == "dac"
    assert await order(3, 1) == "adc"
    assert await order(0, None) == "dca"
    assert await order(0, 9_999) == "dca"
    await _done(client, daniel, f"/{notes[1]['id']}/restore")
    assert "".join(await _tree(client, daniel)).replace("b", "") == "dca"


@pytest.mark.asyncio
async def test_a_page_is_never_inside_itself(client, daniel) -> None:
    one, two, three = await _branch(client, daniel, "1", "2", "3")
    for target in (one, two, three):
        _refused(
            await _post(client, daniel, f"/{one['id']}/move", parent_id=target["id"]),
            422, "page_inside_itself",
        )
    assert await _tree(client, daniel) == {"1": {"2": {"3": {}}}}


@pytest.mark.asyncio
async def test_twenty_levels_and_no_more(client, daniel) -> None:
    branch = await _branch(client, daniel, *(str(level) for level in range(1, 21)))
    last = branch[-1]["id"]
    _refused(await _post(client, daniel, parent_id=last), 422, "too_many_levels")
    top, _ = await _branch(client, daniel, "a", "b")
    _refused(
        await _post(client, daniel, f"/{top['id']}/move", parent_id=branch[18]["id"]),
        422, "too_many_levels",
    )
    await _done(client, daniel, f"/{top['id']}/move", parent_id=branch[17]["id"])


@pytest.mark.asyncio
async def test_deleting_an_area_keeps_its_pages_as_they_were(client, daniel) -> None:
    gone, kept = await _area(client, daniel), await _area(client, daniel, name="Trabajo")
    await _note(client, daniel, "Suelta")
    _, child, _ = await _branch(client, daniel, "5", "Redes", "Lab", area_id=gone["id"])
    other = await _note(client, daniel, "Equipo", area_id=kept["id"])
    await _delete(client, daniel, child)

    assert (await client.delete(f"{AREAS}/{gone['id']}", headers=daniel)).status_code == 204

    areas = {n["title"]: n["area_id"] for n in await _get(client, daniel, NOTES)}
    assert areas == {"Suelta": None, "5": None, "Equipo": other["area_id"]}
    assert list(await _tree(client, daniel))[-1] == "5"
    await _done(client, daniel, f"/{child['id']}/restore")
    assert (await _tree(client, daniel))["5"] == {"Redes": {"Lab": {}}}


@pytest.mark.asyncio
async def test_a_copy_goes_next_to_it_without_what_is_inside(client, daniel) -> None:
    top, first, _ = await _branch(client, daniel, "5", "Redes", "Lab")
    await _note(client, daniel, "Estadística", parent_id=top["id"])
    await _patch(client, daniel, first["id"], pinned=True)
    id = str(uuid4())

    answer = await _done(client, daniel, f"/{first['id']}/duplicate", id=id)

    copy = answer["note"]
    assert (copy["id"], copy["title"], copy["pinned"]) == (id, "Redes (copia)", False)
    assert (first["content"] != doc(), copy["content"]) == (True, doc())
    assert await _tree(client, daniel) == {
        "5": {"Redes": {"Lab": {}}, "Redes (copia)": {}, "Estadística": {}},
    }
    assert list((await _tree(client, daniel))["5"]) == ["Redes", "Redes (copia)", "Estadística"]
    blocks = [block["attrs"]["id"] for block in answer["parents"][0]["content"]["content"]]
    assert blocks[:2] == [first["id"], id]
    again = await _done(client, daniel, f"/{first['id']}/duplicate", id=id)
    assert again == {"note": copy, "parents": []}


# --- The blocks of pages ------------------------------------------------------


@pytest.mark.asyncio
async def test_taking_the_block_away_sends_the_page_to_the_trash(client, daniel) -> None:
    top, child, _ = await _branch(client, daniel, "5", "Redes", "Lab")
    without = (await _write(client, daniel, top, content=doc("Nada"))).json()
    assert await _tree(client, daniel) == {"5": {}}
    assert await _trash(client, daniel) == [("Redes", 1)]

    # And undoing it brings the page back.
    back = await _write(client, daniel, without, content=doc("Nada", page(child["id"])))
    assert back.status_code == 200
    assert await _tree(client, daniel) == {"5": {"Redes": {"Lab": {}}}}
    assert await _trash(client, daniel) == []


@pytest.mark.asyncio
async def test_an_old_screen_deletes_nothing(client, daniel) -> None:
    top = await _note(client, daniel, "5")
    await _note(client, daniel, "Redes", parent_id=top["id"])
    _refused(await _write(client, daniel, top, content=doc("Viejo")), 409, "note_changed")
    assert await _tree(client, daniel) == {"5": {"Redes": {}}}


@pytest.mark.asyncio
async def test_a_block_is_of_a_page_inside_and_a_mention_of_any(client, daniel) -> None:
    top, child, grandchild = await _branch(client, daniel, "5", "Redes", "Lab")
    other = await _note(client, daniel, "Otra")
    blocks = top["content"]["content"]
    for stranger in (other, grandchild, top):
        _refused(
            await _write(client, daniel, top, content=doc(*blocks, page(stranger["id"]))),
            422, "page_not_inside",
        )
    _refused(
        await _post(client, daniel, title="x", content=doc(page(other["id"]))),
        422, "page_not_inside",
    )
    mentioned = doc(*blocks, p(*(mention(n["id"]) for n in (other, grandchild, top))))
    written = await _write(client, daniel, top, content=mentioned)
    assert written.status_code == 200

    # A page deleted for good does not stop the ones that name it.
    await _delete(client, daniel, other)
    gone = await client.delete(f"{NOTES}/{other['id']}/permanent", headers=daniel)
    assert gone.status_code == 204
    content = doc(*mentioned["content"], "más")
    assert (await _write(client, daniel, written.json(), content=content)).status_code == 200
    _refused(
        await _write(client, daniel, child, content=doc(p(mention(other["id"])))),
        404, "not_found",
    )


# --- The trash -----------------------------------------------------------------


@pytest.mark.asyncio
async def test_a_branch_is_deleted_and_comes_back_the_same(client, daniel) -> None:
    top, child, grandchild = await _branch(client, daniel, "5", "Redes", "Lab")
    before = await _get(client, daniel, NOTES)

    answer = await _delete(client, daniel, child)

    assert answer["note"] is None
    [parent] = answer["parents"]
    assert (parent["id"], parent["content"]) == (top["id"], doc())
    assert await _tree(client, daniel) == {"5": {}}
    assert await _titles(client, daniel, "Lab") == []
    for gone in (child, grandchild):
        path = f"{NOTES}/{gone['id']}"
        assert (await client.get(path, headers=daniel)).status_code == 404
        assert (await client.delete(path, headers=daniel)).status_code == 404
        assert (await _patch(client, daniel, gone["id"], pinned=True)).status_code == 404
        assert (await _write(client, daniel, gone, title="x")).status_code == 404
        assert (await _post(client, daniel, f"/{gone['id']}/move")).status_code == 404
        copied = await _post(client, daniel, f"/{gone['id']}/duplicate", id=str(uuid4()))
        assert copied.status_code == 404
        assert (await _post(client, daniel, parent_id=gone["id"])).status_code == 404

    restored = await _done(client, daniel, f"/{child['id']}/restore")
    assert restored["note"] == child
    assert restored["parents"][0]["content"] == top["content"]
    assert await _read(client, daniel, grandchild) == grandchild
    after = await _get(client, daniel, NOTES)
    assert [{**n, "edited_at": 0} for n in after] == [{**n, "edited_at": 0} for n in before]
    assert (await _post(client, daniel, f"/{child['id']}/restore")).status_code == 404


@pytest.mark.asyncio
async def test_each_time_brings_back_only_what_went_with_it(client, daniel) -> None:
    _, child, grandchild = await _branch(client, daniel, "5", "Redes", "Lab")
    await _delete(client, daniel, grandchild)
    await _delete(client, daniel, child)
    assert await _trash(client, daniel) == [("Redes", 0), ("Lab", 0)]
    await _done(client, daniel, f"/{child['id']}/restore")
    assert await _tree(client, daniel) == {"5": {"Redes": {}}}
    await _done(client, daniel, f"/{grandchild['id']}/restore")
    assert await _tree(client, daniel) == {"5": {"Redes": {"Lab": {}}}}


@pytest.mark.asyncio
async def test_without_its_parent_it_comes_back_to_the_area(client, daniel) -> None:
    area = await _area(client, daniel)
    top, child, grandchild = await _branch(client, daniel, "5", "Redes", "Lab", area_id=area["id"])
    await _delete(client, daniel, child)
    await _delete(client, daniel, top)
    back = await _done(client, daniel, f"/{child['id']}/restore")
    assert (back["note"]["parent_id"], back["note"]["area_id"]) == (None, area["id"])
    assert back["parents"] == []
    assert await _tree(client, daniel) == {"Redes": {"Lab": {}}}
    # And a parent deleted for good leaves what was deleted before it.
    await _delete(client, daniel, grandchild)
    await _delete(client, daniel, child)
    gone = await client.delete(f"{NOTES}/{child['id']}/permanent", headers=daniel)
    assert gone.status_code == 204
    assert await _trash(client, daniel) == [("Lab", 0), ("5", 0)]
    await _done(client, daniel, f"/{grandchild['id']}/restore")
    assert await _tree(client, daniel) == {"Lab": {}}


@pytest.mark.asyncio
async def test_what_is_in_the_trash_follows_its_parent(client, daniel) -> None:
    area = await _area(client, daniel)
    top, child = await _branch(client, daniel, "5", "Redes")
    await _delete(client, daniel, child)
    await _done(client, daniel, f"/{top['id']}/move", area_id=area["id"])
    back = await _done(client, daniel, f"/{child['id']}/restore")
    assert (back["note"]["parent_id"], back["note"]["area_id"]) == (top["id"], area["id"])


@pytest.mark.asyncio
async def test_only_what_is_in_the_trash_is_deleted_for_good(client, daniel) -> None:
    top, child, _ = await _branch(client, daniel, "5", "Redes", "Lab")
    path = f"{NOTES}/{child['id']}/permanent"
    assert (await client.delete(path, headers=daniel)).status_code == 404
    await _delete(client, daniel, child)
    for status in (204, 404):
        assert (await client.delete(path, headers=daniel)).status_code == status
    assert await _trash(client, daniel) == []
    assert await _tree(client, daniel) == {"5": {}}
    assert (await _post(client, daniel, f"/{child['id']}/restore")).status_code == 404


@pytest.mark.asyncio
@pytest.mark.parametrize("look", ["trash", "create"])
async def test_the_trash_keeps_thirty_days(client, daniel, ana, db_session, look) -> None:
    old, _ = await _branch(client, daniel, "31", "Dentro")
    recent = await _note(client, daniel, "29")
    theirs = await _note(client, ana, "De Ana")
    for who, note, days in ((daniel, old, 31), (daniel, recent, 29), (ana, theirs, 31)):
        await _delete(client, who, note)
        when = datetime.now(UTC) - timedelta(days=days)
        await db_session.execute(
            update(Note).where(Note.deleted_at > datetime.now(UTC) - timedelta(days=1))
            .values(deleted_at=when)
        )
    if look == "trash":
        assert await _trash(client, daniel) == [("29", 0)]
    else:
        await _note(client, daniel, "Nueva")
    left = (await db_session.scalars(select(Note.title).order_by(Note.title))).all()
    assert list(left) == ["29", "De Ana", *(["Nueva"] if look == "create" else [])]


# --- The search -----------------------------------------------------------------


@pytest.mark.asyncio
async def test_search_ignores_accents_and_capitals(client, daniel) -> None:
    await _note(client, daniel, content=doc("Antes de todo, la Guía del curso"))
    await _note(client, daniel, "AÑO NUEVO", content=doc("Fiesta"))
    await _note(client, daniel, "Decompuesta", content=doc("Gui\u0301a"))

    assert await _titles(client, daniel, "guia") == ["Decompuesta", "Redes"]
    assert await _titles(client, daniel, "GUÍA") == ["Decompuesta", "Redes"]
    assert await _titles(client, daniel, "año") == ["AÑO NUEVO"]
    assert await _titles(client, daniel, "ano nuevo") == ["AÑO NUEVO"]
    assert await _titles(client, daniel, "nada de eso") == []


@pytest.mark.asyncio
async def test_search_reads_every_block(client, daniel) -> None:
    bold = {"type": "text", "text": "dia", "marks": [{"type": "bold"}]}
    found = {
        "Tabla": doc(node("table", row("tableCell", "Una", "Guía"))),
        "Aviso": doc(node("callout", p("La Guía"), color="blue", icon="star")),
        "Desplegable": doc(details("Cerrado", p("Guía"))),
        "Casilla": doc(node("taskList", node("taskItem", p("Guía"), checked=True))),
        "Código": doc(node("codeBlock", {"type": "text", "text": "guia = 1"})),
    }
    for title, content in found.items():
        await _note(client, daniel, title, content=content)
    assert sorted(await _titles(client, daniel, "guia")) == sorted(found)
    # A word with a mark in the middle, and a phrase in two cells.
    await _note(client, daniel, "Media", content=doc(p("La me", bold, " aritmética")))
    assert await _titles(client, daniel, "media aritm") == ["Media"]
    assert await _titles(client, daniel, "una guia") == ["Tabla"]
    # What the format is made of is not text.
    for word in ("tableCell", "paragraph", "blue"):
        assert await _titles(client, daniel, word) == []


@pytest.mark.asyncio
async def test_what_sql_reads_as_anything_is_only_a_letter_here(client, daniel) -> None:
    await _note(client, daniel, "Descuento", content=doc("Queda en 50% hoy"))
    await _note(client, daniel, "Variable", content=doc("mi_nombre y C:\\dir"))
    await _note(client, daniel, "Otra", content=doc("Sin nada raro"))

    assert await _titles(client, daniel, "%") == ["Descuento"]
    assert await _titles(client, daniel, "_") == ["Variable"]
    assert await _titles(client, daniel, "C:\\dir") == ["Variable"]
    assert await _titles(client, daniel, "'; drop table notes; --") == []


@pytest.mark.asyncio
async def test_search_brings_the_piece_where_it_appears(client, daniel) -> None:
    far = doc("palabra " * 3000, "aquí está la Guía del curso", "fin " * 900)
    await _note(client, daniel, "Larga", content=far)
    await _note(client, daniel, "Guía de la casa", content=doc("Empieza así. " + "más " * 200))

    by_title, by_text = await _get(client, daniel, NOTES, q="guia")

    assert by_title["excerpt"].startswith("Empieza así.")
    assert "está la Guía del curso. fin" in by_text["excerpt"]
    assert by_text["excerpt"].startswith("…") and by_text["excerpt"].endswith("…")
    assert len(by_text["excerpt"]) < 220


@pytest.mark.asyncio
async def test_a_search_of_spaces_or_too_long(client, daniel) -> None:
    await _note(client, daniel)
    assert await _titles(client, daniel, "  ") == ["Redes"]
    for q in ("x" * 201, "a\x00"):
        assert (await client.get(NOTES, params={"q": q}, headers=daniel)).status_code == 422


# --- Whose it is ------------------------------------------------------------------


@pytest.mark.asyncio
async def test_no_role_opens_what_another_member_keeps(client, daniel, ana) -> None:
    # Both are administrators.
    area, theirs = await _area(client, daniel), await _area(client, ana, name="De Ana")
    note = await _note(client, daniel, content=doc("secreto"), area_id=area["id"])
    trashed = await _note(client, daniel, "Borrada")
    await _delete(client, daniel, trashed)
    own = await _note(client, ana, "De Ana")

    assert await _get(client, ana, AREAS) == [theirs]
    assert [n["id"] for n in await _get(client, ana, NOTES)] == [own["id"]]
    assert await _get(client, ana, NOTES, q="secreto") == []
    assert await _trash(client, ana) == []
    none = str(uuid4())
    for area_id, note_id, gone_id in (
        (area["id"], note["id"], trashed["id"]), (none, none, none),
    ):
        for answer in (
            await client.patch(f"{AREAS}/{area_id}", json={"name": "x"}, headers=ana),
            await client.delete(f"{AREAS}/{area_id}", headers=ana),
            await client.get(f"{NOTES}/{note_id}", headers=ana),
            await _patch(client, ana, note_id, pinned=True),
            await _patch(client, ana, note_id, title="x", edited_at=note["edited_at"]),
            await client.delete(f"{NOTES}/{note_id}", headers=ana),
            await _post(client, ana, f"/{note_id}/move"),
            await _post(client, ana, f"/{note_id}/duplicate", id=str(uuid4())),
            await _post(client, ana, f"/{gone_id}/restore"),
            await client.delete(f"{NOTES}/{gone_id}/permanent", headers=ana),
            # Nor putting a page of their own in it, or naming it.
            await _post(client, ana, title="x", area_id=area_id),
            await _post(client, ana, title="x", parent_id=note_id),
            await _post(client, ana, title="x", content=doc(p(mention(note_id)))),
            await _post(client, ana, f"/{own['id']}/move", area_id=area_id),
            await _post(client, ana, f"/{own['id']}/move", parent_id=note_id),
            await _write(client, ana, own, content=doc(page(note_id))),
            await _write(client, ana, own, content=doc(p(mention(gone_id)))),
        ):
            _refused(answer, 404, "not_found")
    assert await _read(client, daniel, note) == note
    assert await _trash(client, daniel) == [("Borrada", 0)]
    assert await _get(client, daniel, AREAS) == [area]
    assert await _read(client, ana, own) == own


@pytest.mark.asyncio
async def test_a_closed_hub_closes_every_route(client, daniel, db_session) -> None:
    area, note = await _area(client, daniel), await _note(client, daniel)
    await set_hub_access(db_session, "daniel@example.com", False)
    one, its_area = f"{NOTES}/{note['id']}", f"{AREAS}/{area['id']}"
    calls: list[tuple[str, str, Json | None]] = [
        ("GET", AREAS, None), ("POST", AREAS, {"name": "x", "icon": "x"}),
        ("PATCH", its_area, {"name": "x"}), ("DELETE", its_area, None),
        ("GET", NOTES, None), ("POST", NOTES, {"title": "x"}), ("GET", f"{NOTES}/trash", None),
        ("GET", one, None), ("PATCH", one, {"pinned": True}), ("DELETE", one, None),
        ("POST", f"{one}/move", {}), ("POST", f"{one}/duplicate", {"id": str(uuid4())}),
        ("POST", f"{one}/restore", None), ("DELETE", f"{one}/permanent", None),
    ]
    for method, path, body in calls:
        answer = await client.request(method, path, json=body, headers=daniel)
        assert answer.status_code == 404, (method, path)


# --- Limits, the database and two at once -------------------------------------------


@pytest.mark.asyncio
async def test_there_is_a_limit_of_areas_pages_and_space(client, daniel, ana, monkeypatch) -> None:
    assert areas_service.MAX_AREAS == 50
    assert (notes_service.MAX_NOTES, notes_service.MAX_BYTES) == (2_000, 10 * 1024 * 1024)
    monkeypatch.setattr(areas_service, "MAX_AREAS", 1)
    monkeypatch.setattr(notes_service, "MAX_NOTES", 3)
    monkeypatch.setattr(notes_service, "MAX_BYTES", 1_000)
    await _area(client, ana)
    await _note(client, ana, content=doc("x" * 800))

    await _area(client, daniel)
    sent = {"name": "x", "icon": "user"}
    refused = await client.post(AREAS, json=sent, headers=daniel)
    _refused(refused, 422, "too_many_areas")

    first = await _note(client, daniel, content=doc("x" * 500))
    _refused(await _post(client, daniel, content=doc("x" * 500)), 422, "notes_full")
    await _note(client, daniel, content=doc("x" * 150))
    _refused(
        await _write(client, daniel, first, content=doc("x" * 700)), 422, "notes_full"
    )


@pytest.mark.asyncio
async def test_full_it_can_still_be_made_shorter(client, daniel, monkeypatch) -> None:
    first, second = await _note(client, daniel, content=doc("x" * 99)), await _note(client, daniel)
    monkeypatch.setattr(notes_service, "MAX_NOTES", 2)
    monkeypatch.setattr(notes_service, "MAX_BYTES", 10)
    assert (await _write(client, daniel, first, content=doc("x" * 50))).status_code == 200
    assert (await _patch(client, daniel, first["id"], pinned=True)).status_code == 200
    await _done(client, daniel, f"/{second['id']}/move", parent_id=first["id"])
    await _delete(client, daniel, second)
    # The trash counts.
    _refused(await _post(client, daniel, title="x"), 422, "too_many_notes")
    _refused(
        await _post(client, daniel, f"/{first['id']}/duplicate", id=str(uuid4())),
        422, "too_many_notes",
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(("model", "fields", "constraint"), [
    (Area, {"name": " "}, "ck_area_name"),
    (Note, {"content": {"type": "other"}}, "ck_note_content"),
    (Note, {"parent_id": UUID(int=1)}, "ck_note_parent"),
])
async def test_the_database_holds_the_rules_too(
    client, daniel, db_session: AsyncSession, model, fields, constraint
) -> None:
    member = (await db_session.scalars(select(HouseholdMember))).one()
    own = {"id": UUID(int=1), "household_id": member.household_id, "member_id": member.id}
    rest = {"name": "x", "icon": "x"} if model is Area else {"content": doc()}

    with pytest.raises(IntegrityError, match=constraint):
        async with db_session.begin_nested():
            db_session.add(model(**own, position=0, **{**rest, **fields}))


@pytest.mark.asyncio
async def test_they_go_with_the_member(client, daniel, db_session: AsyncSession) -> None:
    area = await _area(client, daniel)
    _, child, _ = await _branch(client, daniel, "5", "Redes", "Lab", area_id=area["id"])
    await _delete(client, daniel, child)
    member_id = await db_session.scalar(select(HouseholdMember.id))

    await db_session.execute(delete(HouseholdMember).where(HouseholdMember.id == member_id))

    for model in (Area, Note):
        assert await db_session.scalar(select(func.count()).select_from(model)) == 0


@pytest_asyncio.fixture
async def factory() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = engine_for(get_settings().test_database_url)
    yield session_factory_for(engine)
    await engine.dispose()


@pytest.mark.asyncio
async def test_two_moves_at_once_never_make_a_circle(factory) -> None:
    """Each one is right alone: «a» inside «b», and «b» inside «a»."""
    a, b = new_id(), new_id()
    async with factory() as session:
        user = User(
            id=new_id(), email="circle@example.com", password_hash="x", display_name="Circle"
        )
        session.add(user)
        await session.flush()
        household, member = await create_household(session, user, "Circle")
        household_id, member_id, user_id = household.id, member.id, user.id
        for at, id in enumerate((a, b)):
            session.add(Note(
                id=id, household_id=household_id, member_id=member_id, position=at, content=doc()
            ))
        await session.commit()

    async def move(page: UUID, into: UUID) -> str:
        async with factory() as session:
            member = await session.get(HouseholdMember, member_id)
            try:
                await note_tree.move(session, member, page, into, None, None)
            except DomainError as error:
                return error.type_slug
            await session.commit()
            return "ok"

    try:
        async with factory() as holder:
            await holder.execute(
                text("SELECT 1 FROM household_members WHERE id = :id FOR UPDATE"),
                {"id": member_id},
            )
            both = [asyncio.create_task(move(a, b)), asyncio.create_task(move(b, a))]
            await until_waiting(factory, 2)
            await holder.rollback()
        assert sorted(await asyncio.gather(*both)) == ["ok", "page_inside_itself"]
    finally:
        async with factory() as session:
            await session.execute(delete(Household).where(Household.id == household_id))
            await session.execute(delete(User).where(User.id == user_id))
            await session.commit()
