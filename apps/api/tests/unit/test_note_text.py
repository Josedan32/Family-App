"""The piece of a note that a list shows."""

import pytest

from family_api.services.note_text import around, one_line


@pytest.mark.parametrize(("text", "expected"), [
    ("", ""),
    ("\n \n Hola ", "Hola"),
    ("Las capas\nTexto", "Las capas. Texto"),
    ("Uno:\nMáscaras\nTablas", "Uno: Máscaras. Tablas"),
    ("Modelo\tEjemplo\nRed\tIP", "Modelo Ejemplo. Red IP"),
])
def test_one_line(text: str, expected: str) -> None:
    assert one_line(text) == expected


def test_around_keeps_the_letters_as_they_were_written() -> None:
    text = "antes " * 40 + "la Guía del curso" + " después" * 40
    piece = around(text, "GUIA")
    assert "la Guía del curso" in piece
    assert piece.startswith("…") and piece.endswith("…")
    assert around("Guía", "guia") == "Guía"
    assert around("Nada", "guia") == "Nada"
