from typing import Literal

from pydantic import BaseModel, ConfigDict


class ModuleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    # Not an enum: a web older than the API ignores the ones it does not know.
    key: str
    scope: Literal["personal", "household"]
    enabled: bool
    can_edit: bool


class ModulesResponse(BaseModel):
    modules: list[ModuleResponse]


class SwitchModuleRequest(BaseModel):
    enabled: bool
