"""What a note says, without the marks of its Markdown."""

import pytest

from family_api.services.note_text import around, plain


@pytest.mark.parametrize(("markdown", "expected"), [
    ("", ""),
    ("&nbsp;\n\nHola", "Hola"),
    ("# Las capas\n\nTexto", "Las capas. Texto"),
    ("Uno:\n\n- [x] Máscaras\n- [ ] Tablas\n  1. Dentro", "Uno: Máscaras. Tablas. Dentro"),
    ("**Media:** suma, *promedio*, ~~no~~ y `TCP`", "Media: suma, promedio, no y TCP"),
    ("[Guía](https://x.example/a_b?c=1) y [**otra**](http://y.example)", "Guía y otra"),
    ("2 \\* 3 \\_ \\# 5 &lt; 6 &amp;amp; 7", "2 * 3 _ # 5 < 6 &amp; 7"),
    ("1\\. No es lista", "1. No es lista"),
    ("```\na = 1\n```\n\n---\n\n> cita", "a = 1. cita"),
    ("Cortado en [un enlace](https://larg", "Cortado en un enlace"),
    ("snake_case y 2 - 1", "snake_case y 2 - 1"),
])
def test_plain(markdown: str, expected: str) -> None:
    assert plain(markdown) == expected


def test_around_keeps_the_letters_as_they_were_written() -> None:
    text = "antes " * 40 + "la Guía del curso" + " después" * 40
    piece = around(text, "GUIA")
    assert "la Guía del curso" in piece
    assert piece.startswith("…") and piece.endswith("…")
    assert around("Guía", "guia") == "Guía"
    assert around("Nada", "guia") == "Nada"
