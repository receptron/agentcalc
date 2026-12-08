# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference answers for DROPNA and DUPLICATED, from pandas itself: DataFrame.dropna(subset, how) and
DataFrame.duplicated(subset, keep) over tables drawn from a fixed seed, with blanks (None) and repeated
rows among them, some under a header row.

Cells are small whole numbers and letters in both cases ("A" and "a" differ, as in pandas), so a row
repeats often. DROPNA's expected rows are the table's own rows at the index pandas keeps; no row kept is
an empty list, which the engine answers as #CALC! (or the header alone).

Writes tests/engine/fixtures/table-clean-reference.json, which tests/engine/test_tableCleanReference.ts
compares the engine against exactly.
Regenerate with:  uv run tests/tools/generate_table_clean_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import random
from pathlib import Path

import pandas as pd

SEED = 20261208
CASES = 60
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "table-clean-reference.json"
POOL = [1, 2, 3, "a", "A", "b"]
KEEPS = {"first": "first", "last": "last", "none": False}


def table(rng):
    width, height = rng.randint(1, 4), rng.randint(1, 10)
    share = rng.choice([0, 0.2, 0.5])
    rows = [[None if rng.random() < share else rng.choice(POOL) for _ in range(width)] for _ in range(height)]
    return [rng.choice(rows[: index + 1]) if rng.random() < 0.3 else row for index, row in enumerate(rows)]


def subset(rng, width):
    """Left out, or 1-based column numbers in a random order, as the formula writes them."""
    if rng.random() < 0.5:
        return None, None
    picks = rng.sample(range(width), rng.randint(1, width))
    return picks, "{" + ",".join(str(pick + 1) for pick in picks) + "}"


def args(*parts):
    """The formula's arguments after the table, trailing left-out ones dropped."""
    written = [part or "" for part in parts]
    while written and written[-1] == "":
        written.pop()
    return ",".join(written)


def dropna_case(rng, rows, frame, header):
    columns, written = subset(rng, frame.shape[1])
    how = rng.choice(["any", "all"])
    kept = frame.dropna(subset=columns, how=how).index
    return {"formula": "DROPNA", "arg": args(written, f'"{how.upper() if rng.random() < 0.2 else how}"', "TRUE" if header else None),
            "header": header, "values": rows, "expected": [rows[index] for index in kept]}


def duplicated_case(rng, rows, frame):
    columns, written = subset(rng, frame.shape[1])
    keep = rng.choice(list(KEEPS))
    flags = frame.duplicated(subset=columns, keep=KEEPS[keep])
    return {"formula": "DUPLICATED", "arg": args(written, f'"{keep}"'), "header": False, "values": rows,
            "expected": [[bool(flag)] for flag in flags]}


def main():
    rng = random.Random(SEED)
    cases = []
    for _ in range(CASES):
        rows = table(rng)
        frame = pd.DataFrame(rows, dtype=object)
        cases.append(dropna_case(rng, rows, frame, rng.random() < 0.25))
        cases.append(duplicated_case(rng, rows, frame))
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
