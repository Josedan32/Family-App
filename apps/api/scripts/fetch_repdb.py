"""Download RepDB's exercises to `src/family_api/data/repdb.json`.

    python scripts/fetch_repdb.py

The license (https://github.com/RepDB/exercise-dataset, LICENSE-DATA.md) allows
using them inside the app, not publishing them again, and this repository is
public: the file is ignored by git and downloaded with every build. The version
is pinned in `repdb_links.json`; anything else is an error, which stops the
build and leaves the previous release running.

Standard library only: it runs before the package is installed.
"""

import hashlib
import json
import time
import urllib.request
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "src" / "family_api" / "data"
URL = "https://raw.githubusercontent.com/RepDB/exercise-dataset/{commit}/exercises.json"
FIELDS = (
    "id", "name_en", "name_es", "category", "force_type", "difficulty", "body_part",
    "equipment", "primary_muscles", "secondary_muscles", "instructions_es", "tips_es",
)
ATTEMPTS = 3


def download(url: str) -> bytes:
    for attempt in range(1, ATTEMPTS + 1):
        try:
            with urllib.request.urlopen(url, timeout=60) as response:
                content: bytes = response.read()
                return content
        except OSError:
            if attempt == ATTEMPTS:
                raise
            time.sleep(2 * attempt)
    raise AssertionError("unreachable")


def trim(raw: bytes, commit: str, sha256: str) -> str:
    """Only what the API uses, after checking it is the pinned version."""
    if hashlib.sha256(raw).hexdigest() != sha256:
        raise ValueError(f"RepDB's exercises are not the pinned version {commit}")
    exercises = [
        {field: entry.get(field) for field in FIELDS} | {"poses": len(entry["images"]["flat"])}
        for entry in json.loads(raw)["exercises"]
    ]
    return json.dumps({"commit": commit, "exercises": exercises}, ensure_ascii=False)


def main() -> None:
    links = json.loads((DATA / "repdb_links.json").read_text("utf-8"))
    raw = download(URL.format(commit=links["commit"]))
    (DATA / "repdb.json").write_text(
        trim(raw, links["commit"], links["sha256"]), encoding="utf-8", newline="\n"
    )
    print(f"RepDB {links['commit'][:12]} ready")


if __name__ == "__main__":
    main()
