from datetime import datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from family_api.schemas.amounts import PositiveAmount
from family_api.schemas.names import PRINTABLE

ListKind = Literal["buy", "watch", "plain"]
ItemStatus = Literal["todo", "doing", "done"]
Priority = Literal["high", "medium", "low"]

ListName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=60, pattern=PRINTABLE),
]
# A key the web draws, never a path or markup.
IconKey = Annotated[str, StringConstraints(max_length=30, pattern=r"^[a-z][a-z0-9-]*$")]
ItemName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=200, pattern=PRINTABLE),
]
Note = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=500, pattern=PRINTABLE),
]
# Shown as a link, so nothing but the web: no `javascript:`.
WebLink = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, max_length=2000, pattern=r"^(?i:https?)://[^\s\x00]+$"
    ),
]


def _refuse_nulls(body: BaseModel, *names: str) -> None:
    for name in names:
        if name in body.model_fields_set and getattr(body, name) is None:
            raise ValueError(f"{name} cannot be null")


class CreateListRequest(BaseModel):
    name: ListName
    kind: ListKind
    icon: IconKey


class UpdateListRequest(BaseModel):
    """Only the fields sent change. The kind is for good."""

    name: ListName | None = None
    icon: IconKey | None = None

    @model_validator(mode="after")
    def _nothing_is_cleared(self) -> Self:
        _refuse_nulls(self, "name", "icon")
        return self


class NewItem(BaseModel):
    name: ItemName
    group_name: ListName | None = None
    price_minor: PositiveAmount | None = None
    priority: Priority | None = None
    url: WebLink | None = None
    note: Note | None = None
    status: ItemStatus = "todo"


class AddItemsRequest(BaseModel):
    items: Annotated[list[NewItem], Field(min_length=1, max_length=200)]


class UpdateItemRequest(BaseModel):
    """Only the fields sent change. Null clears the optional ones."""

    name: ItemName | None = None
    group_name: ListName | None = None
    price_minor: PositiveAmount | None = None
    priority: Priority | None = None
    url: WebLink | None = None
    note: Note | None = None
    status: ItemStatus | None = None
    transaction_id: UUID | None = None
    card_purchase_id: UUID | None = None

    @model_validator(mode="after")
    def _makes_sense(self) -> Self:
        _refuse_nulls(self, "name", "status")
        if self.transaction_id is not None and self.card_purchase_id is not None:
            raise ValueError("a thing is paid once")
        return self


class ItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    group_name: str | None
    price_minor: int | None
    priority: Priority | None
    url: str | None
    note: str | None
    status: ItemStatus
    done_at: datetime | None
    transaction_id: UUID | None
    card_purchase_id: UUID | None


class GroupResponse(BaseModel):
    """What the things of a group cost, those without a price aside."""

    model_config = ConfigDict(from_attributes=True)

    # Null for the ones in no group.
    name: str | None
    todo_minor: int
    done_minor: int


class ListResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    kind: ListKind
    icon: str
    currency: str
    to_buy_minor: int
    groups: list[GroupResponse]
    items: list[ItemResponse]
