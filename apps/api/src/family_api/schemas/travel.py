from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from family_api.services.travel import country_codes

TravelStatus = Literal["visited", "wish", "home"]


def _known_country(code: str) -> str:
    if code not in country_codes():
        raise ValueError("unknown country")
    return code


CountryCode = Annotated[str, AfterValidator(_known_country)]
CityName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
]
# Its other end, the current year, depends on the household: the service checks it.
Year = Annotated[int, Field(ge=1900, le=9999)]


class CreatePlaceRequest(BaseModel):
    status: TravelStatus
    country_code: CountryCode
    city: CityName | None = None
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    year: Year | None = None

    @model_validator(mode="after")
    def _makes_sense(self) -> Self:
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude and longitude go together")
        if self.latitude is not None and self.city is None:
            raise ValueError("only a city has coordinates")
        if self.year is not None and self.status != "visited":
            raise ValueError("only a visit has a year")
        return self


class UpdatePlaceRequest(BaseModel):
    """Only the fields sent change. A null year takes it away."""

    status: TravelStatus | None = None
    year: Year | None = None

    @model_validator(mode="after")
    def _status_is_not_cleared(self) -> Self:
        if "status" in self.model_fields_set and self.status is None:
            raise ValueError("status cannot be null")
        return self


class PlaceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    status: TravelStatus
    country_code: str
    city: str | None
    latitude: float | None
    longitude: float | None
    year: int | None
