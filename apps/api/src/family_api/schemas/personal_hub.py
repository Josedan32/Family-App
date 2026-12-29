from uuid import UUID

from pydantic import BaseModel, Field


class HubAccessResponse(BaseModel):
    enabled: bool


class SetBudgetRequest(BaseModel):
    amount_minor: int = Field(gt=0)


class BudgetLimitResponse(BaseModel):
    category_id: UUID
    amount_minor: int
