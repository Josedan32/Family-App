"""What a note says, without the marks of its Markdown."""

import re
import unicodedata
from html import unescape

_MARKS = "\u0300-\u036f"
# How much is shown around what was searched.
_BEFORE, _AFTER = 40, 160

_LINK = re.compile(r"!?\[((?:\\.|[^\]\\])*)\]\([^)\s]*(?:\)|$)")
_LINE_START = re.compile(
    r"^\s*(?:>\s*)*(?:#{1,6}\s+|[-+*]\s+(?:\[[ xX]\]\s+)?|\d{1,9}[.)]\s+)?"
)
_NOT_TEXT = re.compile(r"^\s*(?:```.*|(?:-\s*){3,}|(?:\*\s*){3,})$")
_ESCAPE_OR_MARK = re.compile(r"\\([!-/:-@\[-`{-~])|[*`]|~~")


def fold(text: str) -> str:
    """Without accents or capitals. The same as `notes._folded`, in SQL."""
    return re.sub(f"[{_MARKS}]", "", unicodedata.normalize("NFD", text)).lower()


def _line(source: str) -> str:
    text = _LINK.sub(r"\1", _LINE_START.sub("", source, count=1))
    text = _ESCAPE_OR_MARK.sub(lambda found: found[1] or "", text)
    return " ".join(unescape(text).split())


def plain(markdown: str) -> str:
    """In one line, with a stop between what were two."""
    lines = [_line(line) for line in markdown.splitlines() if not _NOT_TEXT.match(line)]
    lines = [line for line in lines if line]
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
