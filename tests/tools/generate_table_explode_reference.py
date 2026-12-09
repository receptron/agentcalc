# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference answers for EXPLODE, from pandas itself: df.assign(c=df[c].str.split(sep)).explode(c) over
tables drawn from a fixed seed, some under a header row.

The list column holds delimited text with empty items among them ("a;;b", "x;"), empty text and blanks
(None); the other columns hold numbers, letters and blanks, which pandas repeats on every item's row.
With ignore_empty the empty items are dropped from each list before exploding, and a list left empty
explodes to one NaN row, as pandas explodes an empty list.

Writes tests/engine/fixtures/table-explode-reference.json, which tests/engine/test_tableExplodeReference.ts
compares the engine against exactly.
Regenerate with:  uv run tests/tools/generate_table_explode_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import random
from pathlib import Path

import pandas as pd

SEED = 20261209
CASES = 80
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "table-explode-reference.json"
OTHER_POOL = [1, 2, 3.5, "a", "B", None]
ITEMS = ["a", "b", "x y", "東京", "", "a"]
DELIMITERS = [";", ", ", "|", "--"]


def listed(rng, sep):
    """A list cell: blank, empty text, or a few items (some empty) joined by the delimiter."""
    roll = rng.random()
    if roll < 0.1:
        return None
    if roll < 0.15:
        return ""
    return sep.join(rng.choice(ITEMS) for _ in range(rng.randint(1, 4)))


def table(rng, sep, column):
    width, height = rng.randint(max(1, column + 1), 4), rng.randint(1, 8)
    return [[listed(rng, sep) if at == column else rng.choice(OTHER_POOL) for at in range(width)] for _ in range(height)]


def without_empty(items):
    """ignore_empty: the empty items dropped; a list left empty explodes to NaN in pandas."""
    return [item for item in items if item != ""] if isinstance(items, list) else items


def exploded(rows, names, column, sep, ignore_empty):
    frame = pd.DataFrame(rows, columns=names, dtype=object)
    split = frame[names[column]].str.split(sep, regex=False)
    if ignore_empty:
        split = split.map(without_empty)
    out = frame.assign(**{names[column]: split}).explode(names[column])
    return [[None if pd.isna(cell) else cell for cell in row] for row in out.values.tolist()]


def case(rng):
    sep, column = rng.choice(DELIMITERS), rng.randint(0, 2)
    rows = table(rng, sep, column)
    header, ignore_empty = rng.random() < 0.3, rng.random() < 0.3
    names = [f"h{at + 1}" for at in range(len(rows[0]))]
    written = f'"{names[column]}"' if header and rng.random() < 0.5 else str(column + 1)
    expected = exploded(rows, names, column, sep, ignore_empty)
    return {"column": written, "delimiter": sep, "header": header, "ignoreEmpty": ignore_empty, "values": rows,
            "expected": [names, *expected] if header else expected}


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
