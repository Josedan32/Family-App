"""A month outside is "2027-01"; inside it is its first day."""

from datetime import date
from typing import Annotated, Any

from pydantic import BeforeValidator, PlainSerializer, WithJsonSchema

from family_api.errors import InvalidPeriodError
from family_api.periods import month_bounds

MONTH_PATTERN = r"^(19|20)\d{2}-(0[1-9]|1[0-2])$"


def _month(value: Any) -> Any:
    if not isinstance(value, str):
        return value
    try:
        return month_bounds(value)[0]
    except InvalidPeriodError:
        raise ValueError("A month is written YYYY-MM") from None


Month = Annotated[
    date,
    BeforeValidator(_month),
    PlainSerializer(lambda month: f"{month.year:04d}-{month.month:02d}", return_type=str),
    WithJsonSchema({"type": "string", "pattern": MONTH_PATTERN}),
]
