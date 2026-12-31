"""The limits of every amount the API takes."""

from typing import Annotated

from pydantic import Field

# The largest integer a browser reads back exactly. It also fits the columns.
MAX_AMOUNT_MINOR = 2**53 - 1

PositiveAmount = Annotated[int, Field(gt=0, le=MAX_AMOUNT_MINOR)]
AmountOrZero = Annotated[int, Field(ge=0, le=MAX_AMOUNT_MINOR)]
