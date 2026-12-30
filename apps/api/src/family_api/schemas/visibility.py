from typing import Literal

from pydantic import BaseModel

Level = Literal["private", "summary", "public"]

# Spanish copy lives here, next to the rules it describes, so the settings
# screen cannot drift away from what the backend actually does
# (docs/visibility-rules.md §6).
DISCLOSURES = [
    "Tus aportes y los gastos que pagas para el hogar los ven todos. Tu configuración "
    "controla quién ve tus ingresos, gastos, ahorros y deudas.",
]


class VisibilitySettingsRequest(BaseModel):
    income: Level
    expenses: Level
    savings: Level
    debts: Level


class VisibilitySettingsResponse(BaseModel):
    income: Level
    expenses: Level
    savings: Level
    debts: Level
    disclosures: list[str]
