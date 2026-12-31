"""What a member's photo can be: a small image inside the row, never an address.

An address would make every relative's browser ask someone else's server for
it. The first bytes are checked because the declared type is only a claim.
"""

import binascii
import re

_DATA_URL = re.compile(r"data:image/(jpeg|png|webp);base64,(.+)")


def _starts_as(kind: str, content: bytes) -> bool:
    if kind == "jpeg":
        return content.startswith(b"\xff\xd8\xff")
    if kind == "png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    return content.startswith(b"RIFF") and content[8:12] == b"WEBP"


def is_photo(value: str) -> bool:
    match = _DATA_URL.fullmatch(value)
    if match is None:
        return False
    try:
        content = binascii.a2b_base64(match[2], strict_mode=True)
    except ValueError:
        return False
    return _starts_as(match[1], content)
