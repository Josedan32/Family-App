from typing import Annotated

from pydantic import StringConstraints

# Postgres stores no NUL in a text, and an all-spaces name reads as none.
_PRINTABLE = r"^[^\x00]*$"

HouseholdName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=120, pattern=_PRINTABLE),
]
CategoryName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=60, pattern=_PRINTABLE),
]
