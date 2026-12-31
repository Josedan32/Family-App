"""RepDB's exercises in the words of our catalog.

Their data is not in the repository (see `scripts/fetch_repdb.py`). Ours is only
`data/repdb_links.json`: which exercises are the same one, checked by eye, and
the names we changed because another exercise already had them.
"""

import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import replace
from typing import Any

from family_api.services.exercise_catalog import (
    CatalogExercise,
    Equipment,
    Measure,
    Muscle,
    exercise_from,
)
from family_api.services.exercise_names import SYNONYMS, with_other_words

KEY_PREFIX = "repdb-"

_MUSCLE: dict[str, Muscle] = {
    "abductors": "abductors", "adductors": "adductors",
    "anterior_deltoid": "shoulders", "lateral_deltoid": "shoulders",
    "posterior_deltoid": "shoulders", "infraspinatus_teres_minor": "shoulders",
    "supraspinatus": "shoulders",
    "biceps_brachii": "biceps", "brachialis": "biceps",
    "brachioradialis": "forearms", "forearms": "forearms",
    "forearm_extensors": "forearms", "forearm_flexors": "forearms",
    "erector_spinae": "lower_back", "quadratus_lumborum": "lower_back",
    "gastrocnemius": "calves", "soleus": "calves", "tibialis_anterior": "calves",
    "gluteus_maximus": "glutes", "gluteus_medius": "glutes",
    "hamstrings": "hamstrings", "hip_flexors": "quadriceps", "quadriceps": "quadriceps",
    "latissimus_dorsi": "lats", "rhomboids": "middle_back", "trapezius": "traps",
    "obliques": "abdominals", "rectus_abdominis": "abdominals",
    "transverse_abdominis": "abdominals",
    "pectoralis_major": "chest", "serratus_anterior": "chest",
    "triceps_brachii": "triceps",
}
# Theirs come in alphabetical order, which would file a squat under glutes. What
# an exercise trains first is the muscle its part of the body is trained for.
_FIRST: dict[str, tuple[Muscle, ...]] = {
    "upper_legs": ("quadriceps", "adductors", "abductors", "glutes", "hamstrings"),
    "back": ("lats", "middle_back", "lower_back", "traps"),
    "core": ("abdominals", "lower_back"),
    "shoulders": ("shoulders", "traps"),
    "upper_arms": ("biceps", "triceps"),
    "chest": ("chest",),
    "full_body": ("quadriceps", "lower_back", "shoulders"),
    "lower_legs": ("calves",),
    "lower_arms": ("forearms",),
}
_EQUIPMENT: dict[str | None, Equipment] = {
    None: "body_only", "pull_up_bar": "body_only", "flat_bench": "body_only",
    "dip_station": "body_only", "plyo_box": "body_only",
    "barbell": "barbell", "dumbbell": "dumbbell", "ez_bar": "ez_bar",
    "kettlebell": "kettlebells", "cable": "cable",
    "lat_pulldown_machine": "cable", "seated_row_machine": "cable",
    "resistance_band": "bands", "loop_band": "bands",
    "stability_ball": "exercise_ball",
    "medicine_ball": "medicine_ball", "slam_ball": "medicine_ball", "wall_ball": "medicine_ball",
    "ab_wheel": "other", "battle_rope": "other", "bicycle": "other", "bosu_ball": "other",
    "climbing_rope": "other", "jump_rope": "other", "plates": "other", "rings": "other",
    "sandbag": "other", "sled": "other", "suspension_trainer": "other", "trap_bar": "other",
    "wrist_roller": "other",
    "air_bike": "machine", "elliptical": "machine", "glute_ham_developer": "machine",
    "hack_squat": "machine", "leg_curl": "machine", "leg_extension": "machine",
    "leg_press": "machine", "pec_deck": "machine", "rower": "machine", "ski_erg": "machine",
    "stair_climber": "machine", "stationary_bike": "machine", "treadmill": "machine",
}
_CATEGORY = {"olympic": "olympic_weightlifting"}
_LEVEL = {"advanced": "expert"}

# The glossary's word for each thing, whichever one they used.
_WORDS = (
    (r"\bPesas Rusas\b", "Kettlebells"), (r"\bPesa Rusa\b", "Kettlebell"),
    (r"\bBarra EZ\b", "Barra Z"), (r"\bPush-Ups\b", "Flexiones"), (r"\bPush-Up\b", "Flexión"),
)
_PROPER = {
    "Arnold", "Copenhague", "Jefferson", "Pallof", "Pendlay", "Pilates", "Scott",
    "Smith", "Spiderman", "Spoto", "Svend", "Zercher", "Zottman",
}
_SYNONYMS = (
    *SYNONYMS,
    ("elevación de talones", ("elevación de pantorrillas", "elevación de gemelos")),
    ("isquiotibiales", ("femorales",)),
    ("empuje de cadera", ("hip thrust",)),
)


def _in_our_words(name: str) -> str:
    """Our names only take a capital at the start and in what is named after someone."""
    for theirs, ours in _WORDS:
        name = re.sub(theirs, ours, name, flags=re.IGNORECASE)
    first, *others = name.split(" ")
    return " ".join([
        first,
        *(
            # TRX, II, and the L of L-Sit.
            word if word in _PROPER or word.isupper()
            else word[:2] + word[2:].lower() if word[1:2] == "-"
            else word.lower()
            for word in others
        ),
    ])


def _equipment(theirs: str | None) -> Equipment:
    if theirs is not None and theirs.endswith("_machine"):
        return _EQUIPMENT.get(theirs, "machine")
    return _EQUIPMENT[theirs]


def _muscles(theirs: Iterable[str]) -> list[Muscle]:
    return list(dict.fromkeys(_MUSCLE[muscle] for muscle in theirs))


def _measure(entry: Mapping[str, Any]) -> Measure:
    timed = entry["force_type"] == "static" or entry["category"] in ("stretching", "cardio")
    return "time" if timed else "reps"


def _translate(entry: Mapping[str, Any], names: Mapping[str, str]) -> CatalogExercise:
    theirs = _in_our_words(entry["name_es"])
    name = names.get(entry["id"], theirs)
    order = _FIRST[entry["body_part"]]
    # A resting pose trains nothing, and every exercise needs a muscle.
    primary = _muscles(entry["primary_muscles"] or []) or [order[0]]
    primary.sort(key=lambda muscle: order.index(muscle) if muscle in order else len(order))
    return CatalogExercise(
        key=f"{KEY_PREFIX}{entry['id']}",
        name=name,
        name_en=entry["name_en"],
        aliases=tuple(with_other_words(name, [theirs], _SYNONYMS)),
        primary_muscles=tuple(primary),
        secondary_muscles=tuple(
            muscle for muscle in _muscles(entry["secondary_muscles"] or [])
            if muscle not in primary
        ),
        equipment=_equipment(entry["equipment"]),
        category=_CATEGORY.get(entry["category"], entry["category"]),
        level=_LEVEL.get(entry["difficulty"], entry["difficulty"]),
        measure=_measure(entry),
        drawing=entry["id"],
        poses=entry["poses"],
        instructions=tuple(entry["instructions_es"]),
        tips=tuple(entry["tips_es"]),
    )


def _other_names(ours: CatalogExercise, twin: CatalogExercise) -> tuple[str, ...]:
    said = (ours.name.casefold(), ours.name_en.casefold())
    names = dict.fromkeys((*ours.aliases, twin.name, twin.name_en))
    return tuple(name for name in names if name.casefold() not in said)


def merge(
    ours: Sequence[Mapping[str, Any]],
    theirs: Sequence[Mapping[str, Any]],
    same: Mapping[str, str],
    names: Mapping[str, str],
) -> list[CatalogExercise]:
    """Ours with the drawing of the ones that are the same, then the rest of theirs.

    An exercise of ours never changes its key or name: saved routines show them.
    """
    drawn = {entry["id"]: _translate(entry, names) for entry in theirs}
    unknown = ({*same.values(), *names} - drawn.keys()) | (
        same.keys() - {entry["key"] for entry in ours}
    )
    if unknown:
        raise ValueError(f"repdb_links.json names exercises that do not exist: {sorted(unknown)}")
    merged = []
    for entry in ours:
        exercise = exercise_from(entry)
        if exercise.key in same:
            twin = drawn[same[exercise.key]]
            exercise = replace(
                exercise,
                aliases=_other_names(exercise, twin),
                drawing=twin.drawing, poses=twin.poses,
                instructions=twin.instructions, tips=twin.tips,
            )
        merged.append(exercise)
    matched = set(same.values())
    return [*merged, *(exercise for id_, exercise in drawn.items() if id_ not in matched)]
