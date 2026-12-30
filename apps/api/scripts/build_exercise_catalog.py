"""Build `src/family_api/data/exercises.json`.

    python scripts/build_exercise_catalog.py [--source exercises.json]

Combines three things: the pinned release of free-exercise-db, our Spanish names
(`exercise_catalog/names_es.json`) and the exercises it lacks
(`exercise_catalog/extra_exercises.json`). Photos and instructions are dropped.
"""

import argparse
import hashlib
import json
from collections import Counter
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import httpx

SOURCE_URL = (
    "https://raw.githubusercontent.com/yuhonas/free-exercise-db/v1.1.0/dist/exercises.json"
)
SOURCE_SHA256 = "11a126919fd0778c7fc9b696ecee9f003876bd854f830d9def5fe02727884755"

HERE = Path(__file__).resolve().parent
NAMES = HERE / "exercise_catalog" / "names_es.json"
EXTRAS = HERE / "exercise_catalog" / "extra_exercises.json"
OUTPUT = HERE.parent / "src" / "family_api" / "data" / "exercises.json"

TIMED_CATEGORIES = {"stretching", "cardio"}

# Other words people use for the same thing: each one found in a name adds the
# name written the other way.
SYNONYMS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("pantorrillas", ("gemelos",)),
    ("pantorrilla", ("gemelos",)),
    ("flexiones", ("lagartijas",)),
    ("jalón al pecho", ("polea al pecho",)),
    ("zancada", ("desplante", "estocada")),
    ("kettlebells", ("pesas rusas",)),
    ("kettlebell", ("pesa rusa",)),
    ("en smith", ("en multipower",)),
    ("caminadora", ("trotadora",)),
    ("predicador", ("scott",)),
    ("femoral", ("isquiotibiales",)),
    ("encogimiento de hombros", ("shrug",)),
    ("al cajón", ("al banco",)),
    ("balón", ("fitball",)),
)


class CatalogError(ValueError):
    pass


def _key(value: str) -> str:
    return "ez_bar" if value == "e-z curl bar" else value.replace(" ", "_")


def _aliases(name: str, written: Sequence[str]) -> list[str]:
    lowered = name.casefold()
    swapped = [
        lowered.replace(word, other)
        for word, others in SYNONYMS
        if word in lowered
        # The plural already covers the singular inside it.
        and f"{word}s" not in lowered
        for other in others
    ]
    return [alias for alias in dict.fromkeys([*written, *swapped]) if alias.casefold() != lowered]


def _entry(source: Mapping[str, Any], spanish: Mapping[str, Any]) -> dict[str, Any]:
    category = _key(source["category"])
    return {
        "key": source["id"],
        "name": spanish["name"],
        "name_en": source["name"],
        "aliases": _aliases(spanish["name"], spanish.get("aliases", [])),
        "primary_muscles": [_key(m) for m in source["primaryMuscles"]],
        "secondary_muscles": [_key(m) for m in source["secondaryMuscles"]],
        "equipment": spanish.get("equipment", _key(source["equipment"])),
        "category": category,
        "level": source["level"],
        "measure": spanish.get("measure", "time" if category in TIMED_CATEGORIES else "reps"),
    }


def _repeated(values: Sequence[str]) -> list[str]:
    return sorted(value for value, count in Counter(values).items() if count > 1)


def build(
    source: Sequence[Mapping[str, Any]],
    names: Mapping[str, Mapping[str, Any]],
    extras: Sequence[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    unmatched = {entry["id"] for entry in source} ^ set(names)
    if unmatched:
        raise CatalogError(f"names and source do not match: {sorted(unmatched)}")
    entries = [_entry(entry, names[entry["id"]]) for entry in source]
    entries += [
        {**extra, "aliases": _aliases(extra["name"], extra["aliases"])} for extra in extras
    ]
    for repeated in (
        _repeated([entry["key"] for entry in entries]),
        _repeated([entry["name"].casefold() for entry in entries]),
    ):
        if repeated:
            raise CatalogError(f"repeated: {repeated}")
    return entries


def _read_source(path: Path | None) -> Any:
    raw = path.read_bytes() if path else httpx.get(SOURCE_URL).raise_for_status().content
    if hashlib.sha256(raw).hexdigest() != SOURCE_SHA256:
        raise CatalogError("the source is not the pinned release")
    return json.loads(raw)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, help="a local copy of the pinned release")
    entries = build(
        _read_source(parser.parse_args().source),
        json.loads(NAMES.read_text("utf-8")),
        json.loads(EXTRAS.read_text("utf-8")),
    )
    # One exercise per line, so a corrected name is a one-line diff.
    lines = ",\n".join(json.dumps(entry, ensure_ascii=False) for entry in entries)
    OUTPUT.write_text(f"[\n{lines}\n]\n", encoding="utf-8", newline="\n")
    print(f"{len(entries)} exercises")


if __name__ == "__main__":
    main()
