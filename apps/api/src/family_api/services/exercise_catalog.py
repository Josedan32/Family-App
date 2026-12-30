"""The exercise catalog: a file of this package, not a table.

A wrong name is fixed with a release, without a migration. The file is built by
`scripts/build_exercise_catalog.py`; do not edit it by hand.
"""

import json
from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache
from importlib import resources
from types import MappingProxyType
from typing import Any, Literal

Measure = Literal["reps", "time"]

MUSCLES = frozenset({
    "abdominals", "abductors", "adductors", "biceps", "calves", "chest", "forearms",
    "glutes", "hamstrings", "lats", "lower_back", "middle_back", "neck", "quadriceps",
    "shoulders", "traps", "triceps",
})
EQUIPMENT = frozenset({
    "bands", "barbell", "body_only", "cable", "dumbbell", "exercise_ball", "ez_bar",
    "foam_roll", "kettlebells", "machine", "medicine_ball", "other",
})


@dataclass(frozen=True)
class CatalogExercise:
    key: str
    name: str
    name_en: str
    aliases: tuple[str, ...]
    primary_muscles: tuple[str, ...]
    secondary_muscles: tuple[str, ...]
    equipment: str
    category: str
    level: str
    measure: Measure


def _exercise(entry: dict[str, Any]) -> CatalogExercise:
    fields: dict[str, Any] = {
        field: tuple(value) if isinstance(value, list) else value
        for field, value in entry.items()
    }
    return CatalogExercise(**fields)


@lru_cache
def load_catalog() -> Mapping[str, CatalogExercise]:
    raw = resources.files("family_api").joinpath("data/exercises.json").read_text("utf-8")
    return MappingProxyType({entry["key"]: _exercise(entry) for entry in json.loads(raw)})
