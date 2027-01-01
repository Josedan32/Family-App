"""The piece of a note that a list shows."""

import re
import unicodedata

_MARKS = "\u0300-\u036f"
# How much is shown around what was searched.
_BEFORE, _AFTER = 40, 160


def fold(text: str) -> str:
    """Without accents or capitals. The same as `notes._folded`, in SQL."""
    return re.sub(f"[{_MARKS}]", "", unicodedata.normalize("NFD", text)).lower()


def one_line(text: str) -> str:
    """With a stop between what were two lines."""
    lines = [line for line in (" ".join(line.split()) for line in text.splitlines()) if line]
    stopped = [line if line[-1] in ".:;,?!…" else f"{line}." for line in lines[:-1]]
    return " ".join([*stopped, *lines[-1:]])


def around(text: str, query: str, *, cut_before: bool = False, cut_after: bool = False) -> str:
    """The piece of `text` where `query` is, or how it begins."""
    text = unicodedata.normalize("NFC", text)
    at = fold(text).find(fold(query))
    if at < 0:
        return text[:_AFTER]
    start, end = max(0, at - _BEFORE), at + len(query) + _AFTER - _BEFORE
    if start:
        start = text.find(" ", start, at) + 1 or start
    before = "…" if start or cut_before else ""
    after = "…" if end < len(text) or cut_after else ""
    return f"{before}{text[start:end].strip()}{after}"
