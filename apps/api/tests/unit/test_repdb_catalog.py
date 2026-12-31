"""The catalog once RepDB's exercises are in. The samples here are invented:
RepDB's own data never enters the repository."""

import hashlib
import json
import sys
from importlib import resources
from pathlib import Path

import pytest

from family_api.services.exercise_catalog import EQUIPMENT, MUSCLES, load_catalog
from family_api.services.repdb import merge

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
from fetch_repdb import trim  # noqa: E402

OURS = {
    "key": "Fake_Row", "name": "Remo inventado", "name_en": "Fake Row", "aliases": ["remo falso"],
    "primary_muscles": ["middle_back"], "secondary_muscles": [], "equipment": "cable",
    "category": "strength", "level": "beginner", "measure": "reps",
}


def _theirs(**changes: object) -> dict:
    return {
        "id": "made-up-row", "name_en": "Made-Up Row", "name_es": "Remo Imaginario con Pesa Rusa",
        "category": "strength", "force_type": "pull", "difficulty": "advanced",
        "body_part": "back", "equipment": "kettlebell",
        "primary_muscles": ["biceps_brachii", "latissimus_dorsi"],
        "secondary_muscles": ["rhomboids", "brachialis"],
        "instructions_es": ["Tira."], "tips_es": ["Despacio."], "poses": 2, **changes,
    }


def _links() -> dict:
    raw = resources.files("family_api").joinpath("data/repdb_links.json").read_text("utf-8")
    return json.loads(raw)


def test_a_new_exercise_speaks_our_words() -> None:
    [_, added] = merge([OURS], [_theirs()], {}, {})

    assert added.key == "repdb-made-up-row"
    assert added.name == "Remo imaginario con kettlebell"
    assert "pesa rusa" in " ".join(added.aliases)
    # Theirs come in alphabetical order: the one it trains goes first.
    assert added.primary_muscles == ("lats", "biceps")
    assert added.secondary_muscles == ("middle_back",)
    assert (added.equipment, added.level, added.measure) == ("kettlebells", "expert", "reps")
    assert (added.drawing, added.poses) == ("made-up-row", 2)
    assert (added.instructions, added.tips) == (("Tira.",), ("Despacio.",))


def test_a_matched_exercise_stays_ours_and_gains_the_drawing() -> None:
    [merged] = merge([OURS], [_theirs()], {"Fake_Row": "made-up-row"}, {})

    assert (merged.key, merged.name, merged.equipment) == ("Fake_Row", "Remo inventado", "cable")
    assert merged.primary_muscles == ("middle_back",)
    assert merged.drawing == "made-up-row"
    assert merged.instructions == ("Tira.",)
    # Their name leads to it too.
    assert "Remo imaginario con kettlebell" in merged.aliases
    assert "remo falso" in merged.aliases


def test_without_a_match_ours_has_no_drawing() -> None:
    [ours, _] = merge([OURS], [_theirs()], {}, {})
    assert (ours.drawing, ours.poses, ours.instructions, ours.tips) == (None, 0, (), ())


def test_a_hold_is_measured_in_time() -> None:
    [hold] = merge([], [_theirs(force_type="static")], {}, {})
    assert hold.measure == "time"


def test_a_name_of_ours_replaces_theirs() -> None:
    [named] = merge([], [_theirs()], {}, {"made-up-row": "Remo raro"})
    assert named.name == "Remo raro"


def test_a_match_with_an_exercise_that_is_not_there_is_an_error() -> None:
    with pytest.raises(ValueError, match="gone"):
        merge([OURS], [_theirs()], {"Fake_Row": "gone"}, {})
    with pytest.raises(ValueError, match="Nobody"):
        merge([OURS], [_theirs()], {"Nobody": "made-up-row"}, {})


def test_only_the_pinned_version_is_accepted() -> None:
    raw = json.dumps({"exercises": [{"id": "a", "images": {"flat": {"main": "a.webp"}}}]}).encode()
    kept = json.loads(trim(raw, "abc", hashlib.sha256(raw).hexdigest()))
    assert (kept["commit"], kept["exercises"][0]["poses"]) == ("abc", 1)
    with pytest.raises(ValueError, match="pinned"):
        trim(raw + b" ", "abc", hashlib.sha256(raw).hexdigest())


def test_every_repdb_exercise_is_in_once() -> None:
    catalog = load_catalog().values()
    drawn = {exercise.drawing for exercise in catalog} - {None}
    added = [exercise for exercise in catalog if exercise.key.startswith("repdb-")]

    assert len(drawn) == 708
    assert len(added) == 708 - len(set(_links()["same"].values()))
    assert all(exercise.instructions and exercise.tips for exercise in catalog if exercise.drawing)


def test_no_key_of_ours_changes_or_goes_away() -> None:
    raw = resources.files("family_api").joinpath("data/exercises.json").read_text("utf-8")
    catalog = load_catalog()
    for entry in json.loads(raw):
        kept = catalog[entry["key"]]
        assert (kept.name, kept.measure, kept.equipment) == (
            entry["name"], entry["measure"], entry["equipment"]
        )


def test_the_whole_catalog_keeps_its_rules() -> None:
    catalog = load_catalog().values()
    names = [exercise.name.casefold() for exercise in catalog]

    assert len(names) == len(set(names))
    for exercise in catalog:
        assert len(exercise.key) <= 120
        assert exercise.primary_muscles, exercise.key
        assert {*exercise.primary_muscles, *exercise.secondary_muscles} <= MUSCLES
        assert exercise.equipment in EQUIPMENT
        assert exercise.level in ("beginner", "intermediate", "expert")


def test_the_web_downloads_the_same_version() -> None:
    web = json.loads((ROOT.parent / "web" / "scripts" / "repdb.json").read_text("utf-8"))
    assert web["commit"] == _links()["commit"]


def test_the_repository_never_holds_repdb_data() -> None:
    ignored = (ROOT.parents[1] / ".gitignore").read_text("utf-8").splitlines()
    assert "apps/api/src/family_api/data/repdb.json" in ignored
    assert "apps/web/public/repdb/" in ignored
