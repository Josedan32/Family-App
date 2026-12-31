from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel

from family_api.schemas.names import CategoryName


class CreateCategoryRequest(BaseModel):
    kind: Literal["income", "expense"]
    name: CategoryName
    icon: str | None = None


class UpdateCategoryRequest(BaseModel):
    name: CategoryName | None = None
    icon: str | None = None


class CategoryResponse(BaseModel):
    id: UUID
    kind: str
    name: str
    icon: str | None
    is_system: bool
    # True only for the single category record_contribution stamps itself
    # ("Aporte al hogar"). `is_system` covers every seeded default (they
    # never change) — this is the narrower "never pick this by
    # hand" signal a picker actually needs.
    is_contribution_category: bool
    # Written only by the API on mirrored rows (contributions, savings
    # withdrawals…). A picker must never offer it.
    is_reserved: bool
    archived_at: datetime | None
