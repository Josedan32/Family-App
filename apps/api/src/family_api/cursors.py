"""The opaque cursor of every list that goes from newest to oldest.

It holds a place, not a row: it still means something once its row is gone.
"""

import base64
from collections.abc import Callable
from datetime import date
from uuid import UUID


class MalformedCursorError(Exception):
    """Raised as a 422 by the router."""


def encode_place(moment: date, id: UUID) -> str:
    return base64.urlsafe_b64encode(f"{moment.isoformat()}|{id}".encode()).decode()


def decode_place[T: date](cursor: str, parse: Callable[[str], T]) -> tuple[T, UUID]:
    try:
        text, _, id = base64.urlsafe_b64decode(cursor).decode().partition("|")
        moment, place_id = parse(text), UUID(id)
    except ValueError:
        raise MalformedCursorError from None
    # The parsers above forgive a lot; only what we issued is a cursor.
    if encode_place(moment, place_id) != cursor:
        raise MalformedCursorError
    return moment, place_id
