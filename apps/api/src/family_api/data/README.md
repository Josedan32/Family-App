# Exercise catalog

`exercises.json` is generated. Do not edit it by hand.

| | |
| --- | --- |
| Source | [yuhonas/free-exercise-db](https://github.com/yuhonas/free-exercise-db), `dist/exercises.json` |
| Version | v1.1.0 (887 exercises) |
| License | The Unlicense (public domain) |

What is ours: the Spanish names and aliases (`scripts/exercise_catalog/names_es.json`)
and the exercises the source lacks (`scripts/exercise_catalog/extra_exercises.json`).

**No photos.** The rights to the source's images are not clear, so they are
neither copied nor linked. Its instructions are left out too.

To correct a name, edit those files and run, from `apps/api`:

```
python scripts/build_exercise_catalog.py
```
