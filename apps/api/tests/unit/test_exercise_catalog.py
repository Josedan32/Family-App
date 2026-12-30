import json
import re
import sys
from importlib import resources
from pathlib import Path

import pytest

from family_api.services.exercise_catalog import EQUIPMENT, MUSCLES, load_catalog

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
from build_exercise_catalog import CatalogError, build  # noqa: E402

FIELDS = {
    "key", "name", "name_en", "aliases", "primary_muscles", "secondary_muscles",
    "equipment", "category", "level", "measure",
}


def _source(**changes: object) -> dict:
    return {
        "id": "Seated_Row", "name": "Seated Row", "force": "pull", "level": "beginner",
        "mechanic": "compound", "equipment": "e-z curl bar", "primaryMuscles": ["middle back"],
        "secondaryMuscles": ["biceps"], "instructions": ["Sit."], "category": "strength",
        "images": ["Seated_Row/0.jpg"], **changes,
    }


def test_the_catalog_covers_the_source_and_the_extras() -> None:
    catalog = load_catalog()

    assert len(catalog) >= 940
    assert all(key == exercise.key for key, exercise in catalog.items())


def test_every_exercise_has_its_own_spanish_name() -> None:
    names = [exercise.name.casefold() for exercise in load_catalog().values()]

    assert all(names)
    assert len(names) == len(set(names))


def test_muscles_equipment_and_measure_come_from_closed_lists() -> None:
    assert len(MUSCLES) == 17
    for exercise in load_catalog().values():
        assert exercise.primary_muscles, exercise.key
        assert {*exercise.primary_muscles, *exercise.secondary_muscles} <= MUSCLES, exercise.key
        assert exercise.equipment in EQUIPMENT, exercise.key
        assert exercise.measure in ("reps", "time"), exercise.key


def test_the_file_ships_with_the_package_and_carries_no_photos_or_instructions() -> None:
    raw = resources.files("family_api").joinpath("data/exercises.json").read_text("utf-8")

    assert all(set(entry) == FIELDS for entry in json.loads(raw))
    assert not re.search(r"\.(jpe?g|png|gif|webp)|https?://", raw, re.IGNORECASE)


@pytest.mark.parametrize(
    ("term", "key"),
    [
        ("jalón", "Wide-Grip_Lat_Pulldown"),
        ("polea al pecho", "Wide-Grip_Lat_Pulldown"),
        ("gemelos", "Standing_Calf_Raises"),
        ("pantorrilla", "Standing_Calf_Raises"),
        ("curl nórdico", "Floor_Glute-Ham_Raise"),
    ],
)
def test_common_names_lead_to_the_exercise(term: str, key: str) -> None:
    exercise = load_catalog()[key]
    assert any(term in name.casefold() for name in (exercise.name, *exercise.aliases))


def test_the_glossary_names_every_muscle_and_equipment() -> None:
    glossary = (ROOT.parents[1] / "docs" / "glossary.md").read_text("utf-8")
    assert [key for key in sorted(MUSCLES | EQUIPMENT) if f"`{key}`" not in glossary] == []


def test_build_keeps_only_the_catalog_fields_and_normalizes_keys() -> None:
    [entry] = build(
        [_source()], {"Seated_Row": {"name": "Remo sentado", "aliases": ["remo en polea"]}}, []
    )

    assert entry == {
        "key": "Seated_Row", "name": "Remo sentado", "name_en": "Seated Row",
        "aliases": ["remo en polea"], "primary_muscles": ["middle_back"],
        "secondary_muscles": ["biceps"], "equipment": "ez_bar", "category": "strength",
        "level": "beginner", "measure": "reps",
    }


def test_build_adds_the_other_common_words_as_aliases() -> None:
    [entry] = build([_source()], {"Seated_Row": {"name": "Elevación de pantorrilla"}}, [])
    assert "elevación de gemelos" in entry["aliases"]


def test_stretches_and_cardio_are_measured_in_time() -> None:
    names = {"Seated_Row": {"name": "Estiramiento"}}
    [entry] = build([_source(category="stretching")], names, [])
    assert entry["measure"] == "time"


@pytest.mark.parametrize(
    "names",
    [
        {},
        {"Seated_Row": {"name": "Remo"}, "Gone": {"name": "Otro"}},
    ],
)
def test_build_rejects_a_translation_that_does_not_match_the_source(names: dict) -> None:
    with pytest.raises(CatalogError):
        build([_source()], names, [])


def test_build_rejects_two_exercises_with_the_same_name() -> None:
    names = {"Seated_Row": {"name": "Remo"}, "Other": {"name": "remo"}}
    with pytest.raises(CatalogError):
        build([_source(), _source(id="Other")], names, [])
