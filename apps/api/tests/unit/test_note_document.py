"""What a page may hold, and what it says."""

from typing import Any
from uuid import uuid4

import pytest

from family_api.note_document import (
    MAX_BYTES,
    checked,
    empty,
    is_icon,
    page_blocks,
    text_of,
    with_page_block,
    without_page_blocks,
)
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
    text,
)


def test_every_block_mark_and_color_is_kept() -> None:
    assert checked(everything()) == everything()
    assert checked(empty()) == empty()


def _link(href: Any) -> Json:
    return doc(p(text("x", {"type": "link", "attrs": {"href": href}})))


def _deep(levels: int) -> Json:
    inside = p("x")
    for _ in range(levels):
        inside = node("blockquote", inside)
    return doc(inside)


@pytest.mark.parametrize("document", [
    {}, {"type": "paragraph"}, {"type": "doc"}, {"type": "doc", "content": [p("x")]},
    {**doc("x"), "attrs": {"version": 2}}, {**doc("x"), "attrs": {"version": True}},
    {**doc("x"), "content": []}, {**doc("x"), "content": "x"}, {**doc("x"), "other": 1},
    doc(node("image", src="https://x.example/a.png")), doc({"type": ["paragraph"]}),
    doc(text("suelto")), doc(node("listItem", p("x"))), doc(node("bulletList", p("x"))),
    doc(node("bulletList", node("listItem", node("blockquote", p("x"))))),
    doc(node("callout", color="blue", icon="star")), doc(node("callout", p("x"), color="blue")),
    doc(node("callout", p("x"), color="red", icon="star")),
    doc(node("callout", p("x"), color="blue", icon="<b>")),
    doc(node("details", node("detailsSummary", text("x")))),
    doc(node("details", node("detailsContent", p("x")), node("detailsSummary"))),
    doc(node("heading", text("x"), level=4)), doc(node("heading", text("x"))),
    doc(p("x", bg="#fff")), doc(p("x", onclick="x")), doc(p("x", bg=["blue"])),
    doc(p(text("x", {"type": "textStyle"}))), doc(p(text("x", {"type": "bold"}, {"type": "bold"}))),
    doc(p(text("x", {"type": "highlight"}))), doc(p(text("")), ), doc(p(text("a\x00"))),
    doc(p({"type": "text", "text": 3})), doc(p(text("\ud800"))),
    doc(node("codeBlock", text("x", {"type": "bold"}))),
    doc(node("orderedList", node("listItem", p("x")), start=float("nan"))),
    doc(node("table")), doc(node("table", node("tableRow", p("x")))),
    doc(node("table", node("tableRow", node("tableCell", p("x"), colspan=10**9)))),
    doc(page("no")), doc(p(mention("../x"))),
    _link("javascript:alert(1)"), _link(" javascript:alert(1)"), _link("data:text/html,x"),
    _link("//x.example"), _link("https://x.example/\na"), _link(None),
    _link("https://" + "x" * 2000),
    _deep(500), _deep(19), doc("x" * (MAX_BYTES + 1)), doc("ñ" * (MAX_BYTES // 2)),
], ids=lambda document: str(document)[:60].encode("ascii", "replace").decode())
def test_what_is_not_in_the_list_is_refused(document: Json) -> None:
    with pytest.raises(ValueError):
        checked(document)


def test_the_limits_are_inside() -> None:
    assert checked(_deep(18))
    assert checked(doc("x" * (MAX_BYTES - 200)))


def test_a_page_goes_once_in_a_text() -> None:
    id = str(uuid4())
    with pytest.raises(ValueError, match="twice"):
        checked(doc(page(id), node("callout", page(id), color="blue", icon="star")))
    assert checked(doc(page(id), p(mention(id), mention(id))))


@pytest.mark.parametrize(("icon", "valid"), [
    ("graduation-cap", True), ("📘", True), ("✈️", True), ("👩‍💻", True), ("🇨🇴", True),
    ("", False), ("Aa", False), ("a b", False), ("<svg>", False), ("ñ", False), ("📘a", False),
    ("x" * 31, False), (None, False), ("📘" * 31, False),
])
def test_an_icon_is_a_key_or_an_emoji(icon: Any, valid: bool) -> None:
    assert is_icon(icon) is valid


def test_what_it_says_for_a_search_and_for_a_file() -> None:
    other, child = uuid4(), uuid4()
    document = doc(
        node("heading", text("Las capas"), level=2),
        p("La ", text("media", {"type": "bold"}), " está en ", mention(str(other)), "."),
        node("taskList", node("taskItem", p("Hecha"), checked=True), node("taskItem", p("Falta"))),
        details("Clase", p("Escondido")),
        node("table", row("tableHeader", "Modelo", "Ejemplo"), row("tableCell", "Red", "a\tb")),
        page(str(child)),
    )
    assert text_of(document) == (
        "Las capas\nLa media está en .\nHecha\nFalta\nClase\nEscondido\n"
        "Modelo\tEjemplo\nRed\ta b"
    )
    assert text_of(document, {other: "Redes", child: "Subredes"}) == (
        "Las capas\nLa media está en Redes.\n[x] Hecha\n[ ] Falta\nClase\nEscondido\n"
        "Modelo\tEjemplo\nRed\ta b\nSubredes"
    )


def test_page_blocks_come_and_go() -> None:
    one, two, new = uuid4(), uuid4(), uuid4()
    nested = node("callout", page(str(two)), color="blue", icon="star")
    document = doc(page(str(one)), nested, "fin")
    assert page_blocks(document) == [one, two]

    gone = without_page_blocks(document, {two})
    assert page_blocks(gone) == [one]
    assert checked(gone)["content"][1]["content"] == [p()]
    assert page_blocks(without_page_blocks(document)) == []
    assert without_page_blocks(document, {new}) == document

    assert page_blocks(with_page_block(document, new)) == [one, two, new]
    assert page_blocks(with_page_block(document, new, after=one)) == [one, new, two]
    assert page_blocks(with_page_block(document, new, after=two)) == [one, two, new]
    assert with_page_block(document, two) == document
    assert with_page_block(empty(), new)["content"] == [page(str(new))]
