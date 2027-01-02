"""Documents of Notas for the tests, as the editor of the web sends them."""

from typing import Any

Json = dict[str, Any]
COLORS = ("gray", "yellow", "green", "blue", "purple", "pink")


def text(words: str, *marks: Json) -> Json:
    return {"type": "text", "text": words, **({"marks": list(marks)} if marks else {})}


def p(*inside: str | Json, **attrs: Any) -> Json:
    found = [text(one) if isinstance(one, str) else one for one in inside]
    return {
        "type": "paragraph", **({"attrs": attrs} if attrs else {}),
        **({"content": found} if found else {}),
    }


def node(kind: str, *inside: Json, **attrs: Any) -> Json:
    return {
        "type": kind, **({"attrs": attrs} if attrs else {}),
        **({"content": list(inside)} if inside else {}),
    }


def doc(*blocks: Json | str) -> Json:
    found = [p(one) if isinstance(one, str) else one for one in blocks]
    return {"type": "doc", "attrs": {"version": 1}, "content": found or [p()]}


def page(id: str) -> Json:
    return node("pageBlock", id=id)


def mention(id: str) -> Json:
    return node("pageMention", id=id)


def details(summary: str, *inside: Json, open: bool = False) -> Json:
    return node(
        "details", node("detailsSummary", text(summary)), node("detailsContent", *inside),
        open=open,
    )


def row(kind: str, *cells: str, bg: str | None = None) -> Json:
    extra = {"colspan": 1, "rowspan": 1, "colwidth": None, "align": None}
    return node("tableRow", *(node(kind, p(cell), **extra) for cell in cells), bg=bg)


def everything() -> Json:
    """Every block, every mark and every color."""
    marks = [{"type": kind} for kind in ("bold", "italic", "underline", "strike")]
    link = {"type": "link", "attrs": {"href": "https://curso.example/a?b=1#c"}}
    return doc(
        *(node("heading", text(f"Título {n}"), level=n, bg=None) for n in (1, 2, 3)),
        *(p(f"Fondo {color}", bg=color) for color in COLORS),
        p(text("Marcas", *marks), text("código", {"type": "code"}), text("enlace", link),
          node("hardBreak"),
          *(text(c, {"type": "highlight", "attrs": {"color": c}}) for c in COLORS)),
        node("bulletList", node("listItem", p("Uno"), node("bulletList",
             node("listItem", p("Dentro"))))),
        node("orderedList", node("listItem", p("Primero")), start=3, type=None),
        node("taskList", node("taskItem", p("Hecha"), checked=True),
             node("taskItem", p("Pendiente"), checked=False)),
        details("Clase", p("Escondido")),
        *(node("callout", p("Ojo"), color=color, icon="lightbulb") for color in COLORS),
        node("callout", p("Con emoji"), color="blue", icon="🏝️"),
        node("blockquote", p("Cita"), bg="gray"),
        node("codeBlock", text("a = 1\nb = 2"), language="python"),
        node("table", row("tableHeader", "Modelo", "Ejemplo"),
             row("tableCell", "Red", "IP", bg="pink")),
        node("horizontalRule"),
        p(),
    )
