"""The exercise catalog: a file of this package, not a table.

A wrong name is fixed with a release, without a migration. Our own file is built
by `scripts/build_exercise_catalog.py`; do not edit it by hand. RepDB's, with the
drawings and instructions, is downloaded by `scripts/fetch_repdb.py`.
"""

import json
from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache
from importlib import resources
from types import MappingProxyType
from typing import Any, Literal, get_args

Measure = Literal["reps", "time"]

Muscle = Literal[
    "abdominals", "abductors", "adductors", "biceps", "calves", "chest", "forearms",
    "glutes", "hamstrings", "lats", "lower_back", "middle_back", "neck", "quadriceps",
    "shoulders", "traps", "triceps",
]
Equipment = Literal[
    "bands", "barbell", "body_only", "cable", "dumbbell", "exercise_ball", "ez_bar",
    "foam_roll", "kettlebells", "machine", "medicine_ball", "other",
]
MUSCLES: frozenset[str] = frozenset(get_args(Muscle))
EQUIPMENT: frozenset[str] = frozenset(get_args(Equipment))


@dataclass(frozen=True)
class CatalogExercise:
    key: str
    name: str
    name_en: str
    aliases: tuple[str, ...]
    primary_muscles: tuple[Muscle, ...]
    secondary_muscles: tuple[Muscle, ...]
    equipment: Equipment
    category: str
    level: str
    measure: Measure
    #: RepDB's id, which is the name of its picture files. None when it has none.
    drawing: str | None = None
    #: 2 when it shows the start and the finish.
    poses: int = 0
    instructions: tuple[str, ...] = ()
    tips: tuple[str, ...] = ()


def exercise_from(entry: Mapping[str, Any]) -> CatalogExercise:
    fields: dict[str, Any] = {
        field: tuple(value) if isinstance(value, list) else value
        for field, value in entry.items()
    }
    return CatalogExercise(**fields)


def _read(name: str) -> Any:
    return json.loads(resources.files("family_api").joinpath(f"data/{name}").read_text("utf-8"))


@lru_cache
def load_catalog() -> Mapping[str, CatalogExercise]:
    # It builds on the classes above.
    from family_api.services.repdb import merge

    links = _read("repdb_links.json")
    try:
        repdb = _read("repdb.json")
    except FileNotFoundError:
        repdb = {"commit": None}
    if repdb["commit"] != links["commit"]:
        raise RuntimeError("RepDB's exercises are missing or old: run scripts/fetch_repdb.py")
    merged = merge(_read("exercises.json"), repdb["exercises"], links["same"], links["names"])
    return MappingProxyType({exercise.key: exercise for exercise in merged})
