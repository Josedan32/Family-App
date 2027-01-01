"""What a page of Notas may hold: the document of its editor, block by block.

A closed list. What is not in it is refused, never dropped in silence, so what a
person wrote is either kept whole or told to them.
"""

import json
import re
import unicodedata
from collections.abc import Callable, Collection, Iterator, Mapping
from typing import Any
from uuid import UUID

Json = dict[str, Any]
Check = Callable[[Any], bool]

VERSION = 1
MAX_BYTES = 500 * 1024
MAX_DEPTH = 20
COLORS = frozenset({"gray", "yellow", "green", "blue", "purple", "pink"})

_KEY = re.compile(r"[a-z][a-z0-9-]*")
_ADDRESS = re.compile(r"https?://[^\s\x00-\x1f\x7f]+", re.IGNORECASE)
_LANGUAGE = re.compile(r"[\w+#.-]{1,40}")


def is_icon(value: Any) -> bool:
    """A key the web draws, or one emoji."""
    if not isinstance(value, str) or not 1 <= len(value) <= 30:
        return False
    if _KEY.fullmatch(value):
        return True
    kinds = {unicodedata.category(letter) for letter in value}
    return "So" in kinds and kinds <= {"So", "Sk", "Mn", "Cf"}


def _whole(low: int, high: int) -> Check:
    return lambda value: type(value) is int and low <= value <= high


def _or_none(check: Check) -> Check:
    return lambda value: value is None or check(value)


def _is_id(value: Any) -> bool:
    try:
        return isinstance(value, str) and str(UUID(value)) == value
    except ValueError:
        return False


def _is_color(value: Any) -> bool:
    return isinstance(value, str) and value in COLORS


def _is_widths(value: Any) -> bool:
    return isinstance(value, list) and len(value) <= 100 and all(
        width is None or _whole(0, 10_000)(width) for width in value
    )


_PAINTED = {"bg": _or_none(_is_color)}
_CELL: dict[str, Check] = {
    "colspan": _whole(1, 100), "rowspan": _whole(1, 1_000), "colwidth": _or_none(_is_widths),
    "align": lambda value: value is None,
}
_ATTRS: Mapping[str, Mapping[str, Check]] = {
    "doc": {"version": lambda value: type(value) is int and value == VERSION},
    "paragraph": _PAINTED,
    "heading": {"level": _whole(1, 3), **_PAINTED},
    "blockquote": _PAINTED,
    "bulletList": {},
    "orderedList": {
        "start": _whole(0, 1_000_000),
        "type": lambda value: value is None or value in ("1", "a", "A", "i", "I"),
    },
    "listItem": {},
    "taskList": {},
    "taskItem": {"checked": lambda value: type(value) is bool},
    "details": {"open": lambda value: type(value) is bool},
    "detailsSummary": {},
    "detailsContent": {},
    "callout": {"color": _is_color, "icon": is_icon},
    "codeBlock": {
        "language": _or_none(lambda v: isinstance(v, str) and bool(_LANGUAGE.fullmatch(v))),
    },
    "table": {},
    "tableRow": _PAINTED,
    "tableCell": _CELL,
    "tableHeader": _CELL,
    "horizontalRule": {},
    "pageBlock": {"id": _is_id},
    "pageMention": {"id": _is_id},
    "hardBreak": {},
    "text": {},
}
_NEEDED = {
    "doc": ("version",), "heading": ("level",), "callout": ("color", "icon"),
    "pageBlock": ("id",), "pageMention": ("id",), "link": ("href",), "highlight": ("color",),
}
_MARKS: Mapping[str, Mapping[str, Check]] = {
    "bold": {}, "italic": {}, "underline": {}, "strike": {}, "code": {},
    "link": {
        "href": lambda value: (
            isinstance(value, str) and len(value) <= 2_000 and bool(_ADDRESS.fullmatch(value))
        ),
    },
    "highlight": {"color": _is_color},
}

_BLOCKS = frozenset({
    "paragraph", "heading", "blockquote", "bulletList", "orderedList", "taskList", "details",
    "callout", "codeBlock", "table", "horizontalRule", "pageBlock",
})
_INLINE = frozenset({"text", "hardBreak", "pageMention"})
_CELLS = frozenset({"tableCell", "tableHeader"})
# What goes inside of each, and whether it can be empty.
_INSIDE: Mapping[str, tuple[Collection[str], bool]] = {
    "doc": (_BLOCKS, False),
    "paragraph": (_INLINE, True),
    "heading": (_INLINE, True),
    "detailsSummary": ({"text"}, True),
    "codeBlock": ({"text"}, True),
    "blockquote": (_BLOCKS, False),
    "callout": (_BLOCKS, False),
    "detailsContent": (_BLOCKS, False),
    "bulletList": ({"listItem"}, False),
    "orderedList": ({"listItem"}, False),
    "taskList": ({"taskItem"}, False),
    "listItem": (_BLOCKS, False),
    "taskItem": (_BLOCKS, False),
    "details": ({"detailsSummary", "detailsContent"}, False),
    "table": ({"tableRow"}, False),
    "tableRow": (_CELLS, True),
    "tableCell": (_BLOCKS, False),
    "tableHeader": (_BLOCKS, False),
}


class TooLongError(ValueError):
    pass


def empty() -> Json:
    return {"type": "doc", "attrs": {"version": VERSION}, "content": [{"type": "paragraph"}]}


def _check_attrs(name: str, attrs: Any, known: Mapping[str, Check]) -> None:
    if not isinstance(attrs, dict):
        raise ValueError(f"the attributes of {name} are not an object")
    for key, value in attrs.items():
        if key not in known or not known[key](value):
            raise ValueError(f"{name} does not take that {str(key)[:40]!a}")
    for key in _NEEDED.get(name, ()):
        if key not in attrs:
            raise ValueError(f"{name} needs its {key}")


def _check_marks(marks: Any, *, allowed: bool) -> None:
    if not isinstance(marks, list) or (marks and not allowed):
        raise ValueError("those marks do not go there")
    seen = set()
    for mark in marks:
        name = mark.get("type") if isinstance(mark, dict) else None
        if not isinstance(name, str) or name not in _MARKS or name in seen:
            raise ValueError("unknown or repeated mark")
        if not mark.keys() <= {"type", "attrs"}:
            raise ValueError(f"{name} brings something unknown")
        seen.add(name)
        _check_attrs(name, mark.get("attrs", {}), _MARKS[name])


def _check_text(node: Json, parent: str) -> None:
    if not node.keys() <= {"type", "text", "marks"}:
        raise ValueError("a text brings something unknown")
    text = node.get("text")
    if not isinstance(text, str) or not text or "\x00" in text:
        raise ValueError("a text needs letters")
    _check_marks(node.get("marks", []), allowed=parent != "codeBlock")


def _check_node(node: Any, parent: str, depth: int, pages: set[str]) -> None:
    name = node.get("type") if isinstance(node, dict) else None
    if not isinstance(name, str) or name not in _ATTRS:
        raise ValueError("unknown block")
    if depth > MAX_DEPTH:
        raise ValueError(f"more than {MAX_DEPTH} levels")
    if name == "text":
        return _check_text(node, parent)
    if not node.keys() <= {"type", "attrs", "content", "marks"}:
        raise ValueError(f"{name} brings something unknown")
    _check_marks(node.get("marks", []), allowed=name in _INLINE)
    _check_attrs(name, node.get("attrs", {}), _ATTRS[name])
    if name == "pageBlock":
        if node["attrs"]["id"] in pages:
            raise ValueError("a page is twice")
        pages.add(node["attrs"]["id"])
    inside = node.get("content", [])
    allowed, can_be_empty = _INSIDE.get(name, ((), True))
    if not isinstance(inside, list) or not (inside or can_be_empty):
        raise ValueError(f"{name} is empty")
    for child in inside:
        kind = child.get("type") if isinstance(child, dict) else None
        if not isinstance(kind, str) or kind not in allowed:
            raise ValueError(f"that does not go inside {name}")
        _check_node(child, name, depth + 1, pages)
    kinds = [child["type"] for child in inside]
    if name in ("listItem", "taskItem") and kinds[0] != "paragraph":
        raise ValueError(f"{name} begins with a text")
    if name == "details" and kinds != ["detailsSummary", "detailsContent"]:
        raise ValueError("details needs its summary and its content")


def checked(document: Json) -> Json:
    """The same document, or a `ValueError`."""
    if document.get("type") != "doc":
        raise ValueError("not a document")
    _check_node(document, "", 0, set())
    # Half of an emoji cannot be encoded, and raises a `ValueError` of its own.
    if len(json.dumps(document, ensure_ascii=False, separators=(",", ":")).encode()) > MAX_BYTES:
        raise TooLongError("a page holds up to 500 KB")
    return document


def _nodes(node: Json) -> Iterator[Json]:
    yield node
    for child in node.get("content", []):
        yield from _nodes(child)


def _ids(document: Json, kind: str) -> list[UUID]:
    return [UUID(node["attrs"]["id"]) for node in _nodes(document) if node["type"] == kind]


def page_blocks(document: Json) -> list[UUID]:
    return _ids(document, "pageBlock")


def mentions(document: Json) -> set[UUID]:
    return set(_ids(document, "pageMention"))


def without_page_blocks(document: Json, pages: Collection[UUID] | None = None) -> Json:
    """Without the blocks of those pages, or of any. What they leave empty gets a line."""

    def kept(node: Json) -> Json:
        if "content" not in node:
            return node
        inside = [
            kept(child) for child in node["content"]
            if child["type"] != "pageBlock"
            or (pages is not None and UUID(child["attrs"]["id"]) not in pages)
        ]
        if not inside and node["content"]:
            inside = [{"type": "paragraph"}]
        return {**node, "content": inside}

    return kept(document)


def with_page_block(document: Json, page: UUID, after: UUID | None = None) -> Json:
    """With the block of a page, next to another one or at the end."""
    if page in page_blocks(document):
        return document
    block = {"type": "pageBlock", "attrs": {"id": str(page)}}

    def placed(node: Json) -> tuple[Json, bool]:
        inside = list(node.get("content", []))
        for at, child in enumerate(inside):
            if child["type"] == "pageBlock" and child["attrs"]["id"] == str(after):
                return {**node, "content": [*inside[: at + 1], block, *inside[at + 1 :]]}, True
            changed, found = placed(child)
            if found:
                inside[at] = changed
                return {**node, "content": inside}, True
        return node, False

    if after is not None:
        changed, found = placed(document)
        if found:
            return changed
    inside = document["content"]
    nothing = len(inside) == 1 and inside[0]["type"] == "paragraph" and not inside[0].get("content")
    return {**document, "content": [block] if nothing else [*inside, block]}


def text_of(document: Json, titles: Mapping[UUID, str] | None = None) -> str:
    """What it says, a line for each block. With `titles`, as it goes in a file."""

    def inline(node: Json) -> str:
        words = []
        for child in node.get("content", []):
            if child["type"] == "text":
                words.append(child["text"])
            elif child["type"] == "hardBreak":
                words.append("\n")
            elif titles is not None:
                words.append(titles.get(UUID(child["attrs"]["id"]), ""))
        return "".join(words)

    def lines(node: Json) -> list[str]:
        kind = node["type"]
        if kind in ("paragraph", "heading", "detailsSummary", "codeBlock"):
            return [inline(node)]
        if kind == "pageBlock":
            return [] if titles is None else [titles.get(UUID(node["attrs"]["id"]), "")]
        if kind == "tableRow":
            cells = [" ".join("\n".join(lines(cell)).split()) for cell in node.get("content", [])]
            return ["\t".join(cells)]
        found = [line for child in node.get("content", []) for line in lines(child)]
        if kind == "taskItem" and titles is not None:
            box = "[x]" if node.get("attrs", {}).get("checked") else "[ ]"
            found[0] = f"{box} {found[0]}"
        return found

    return "\n".join(lines(document))
