from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class NoticeResponse(BaseModel):
    """`subject_id` is the card, the debt, or the category or plan line of a budget."""

    model_config = ConfigDict(from_attributes=True)

    key: str
    kind: Literal["card_payment", "debt_installment", "budget"]
    state: Literal["overdue", "soon", "exceeded", "near"]
    subject_id: UUID
    name: str
    due_on: date | None
    days_left: int | None
    can_dismiss: bool


class NoticesResponse(BaseModel):
    notices: list[NoticeResponse]


class DismissNoticeRequest(BaseModel):
    key: str = Field(min_length=1, max_length=120)


class NoticeSettings(BaseModel):
    emails_enabled: bool


class NoticeRunResponse(BaseModel):
    """Counts only: this answer ends up in another host's log."""

    model_config = ConfigDict(from_attributes=True)

    sent: int
    skipped: int
    failed: int
