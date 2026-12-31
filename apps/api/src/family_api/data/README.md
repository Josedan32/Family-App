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

## RepDB

The drawings, the instructions and the tips come from
[RepDB's free tier](https://github.com/RepDB/exercise-dataset), with 708 more
exercises. Its license (`LICENSE-DATA.md`) allows them inside the app with a
visible credit, which is in Ajustes → Visualización. It forbids publishing them
again, and this repository is public, so:

- `repdb.json` and `apps/web/public/repdb/` are ignored by git. Never commit them.
- Every build downloads the pinned version (`make repdb` on a new checkout). If
  the download fails or is not that version, the build fails.
- No generative AI on the pictures, and nothing from `premium-samples/`.

`repdb_links.json` is ours: the exercises that are the same one, checked picture
by picture (a doubtful one is left out: a wrong drawing is worse than none), and
the names changed because another exercise already had them.

To move to another version, change `commit` and `sha256` there and in
`apps/web/scripts/repdb.json`.
