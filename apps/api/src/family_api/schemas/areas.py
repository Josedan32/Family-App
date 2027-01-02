from typing import Annotated, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, StringConstraints, model_validator

from family_api.schemas.names import PRINTABLE

AreaName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=60, pattern=PRINTABLE),
]
# A key the web draws, never a path or markup.
AreaIcon = Annotated[str, StringConstraints(max_length=30, pattern=r"^[a-z][a-z0-9-]*$")]


class CreateAreaRequest(BaseModel):
    name: AreaName
    icon: AreaIcon


class UpdateAreaRequest(BaseModel):
    """Only the fields sent change."""

    name: AreaName | None = None
    icon: AreaIcon | None = None

    @model_validator(mode="after")
    def _nothing_is_cleared(self) -> Self:
        for name in self.model_fields_set:
            if getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        return self


class AreaResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    icon: str
