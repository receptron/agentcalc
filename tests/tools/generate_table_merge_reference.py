# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference answers for MERGE, from pandas itself: pd.merge(left, right, left_on, right_on, how,
suffixes) over pairs of tables drawn from a fixed seed, joined on one to three key columns.

Keys repeat on both sides and some are missing on one side; a key cell is a whole number, a letter, the
same number written as text ("1" beside 1, which pandas never matches) or blank (None, which pandas
matches with None). Every column is object dtype, as a sheet has no column types. Key headers sometimes
differ between the sides, so both key columns are kept; other headers clash, so the suffixes apply.
Each case writes its keys as headers or 1-based column numbers, one key alone or an array of them.
A merge pandas refuses (suffixes that leave a clash, key lists of different lengths) expects #VALUE!.

An inner join's rows are pandas' left join's matched rows: the same rows as pandas' inner join (checked
below), in the order pandas documents ("preserve the order of the left keys"), which pandas' inner join
itself leaves when a blank key repeats on the right (left keys [1, None], right [1, None, None]).

Writes tests/engine/fixtures/table-merge-reference.json, which tests/engine/test_tableMergeReference.ts
compares the engine against exactly.
Regenerate with:  uv run tests/tools/generate_table_merge_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import random
from pathlib import Path

import pandas as pd

SEED = 20261209
CASES = 160
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "table-merge-reference.json"
KEY_POOL = [1, 2, "a", "b", "1", None]
LEFT_NAMES = ["g", "k", "d", "x", "v"]
RIGHT_NAMES = ["g", "k", "d", "kk", "y", "v"]
HOWS = ["inner", "left", "right", "outer"]
SUFFIXES = [("_l", "_r"), ("", "_r"), ("_a", ""), ("", ""), ("_a", "_a"), ("x", "y")]
TALLEST = 7


def side(rng, names, key_count):
    """A table: its header (key columns first, in a random order with the rest) and its rows."""
    header = rng.sample(names, rng.randint(key_count, len(names)))
    height = rng.randint(0, TALLEST)
    start = rng.randint(0, 50) * 100
    keys = [[rng.choice(KEY_POOL) for _ in range(key_count)] for _ in range(height)]
    rows = [[None] * len(header) for _ in range(height)]
    key_columns = rng.sample(range(len(header)), key_count)
    for r, row in enumerate(rows):
        for c in range(len(header)):
            row[c] = keys[r][key_columns.index(c)] if c in key_columns else start + r * 10 + c
    return header, rows, key_columns


def written_keys(rng, header, columns):
    """How the formula writes the keys: headers or column numbers, one key bare, several as an array."""
    as_numbers = rng.random() < 0.3
    parts = [str(c + 1) if as_numbers else f'"{header[c]}"' for c in columns]
    return parts[0] if len(parts) == 1 and rng.random() < 0.6 else "{" + ",".join(parts) + "}"


def args(*parts):
    written = [part or "" for part in parts]
    while written and written[-1] == "":
        written.pop()
    return ",".join(written)


def rows_of(frame):
    return frame.astype(object).where(frame.notna(), None).values.tolist()


def in_left_order(left, right, left_on, right_on, suffixes, merged):
    """pandas' inner join in its documented order: its left join's matched rows, checked to be the same rows."""
    joined = pd.merge(left, right, left_on=left_on, right_on=right_on, how="left", suffixes=suffixes, indicator="__side")
    matched = joined[joined["__side"] == "both"].drop(columns="__side")
    assert sorted(map(repr, rows_of(matched))) == sorted(map(repr, rows_of(merged)))
    return matched


def answer(left, right, left_on, right_on, how, suffixes):
    try:
        merged = pd.merge(left, right, left_on=left_on, right_on=right_on, how=how, suffixes=suffixes)
    except Exception:  # pandas refuses: the engine answers #VALUE!
        return "#VALUE!"
    if how == "inner":
        merged = in_left_order(left, right, left_on, right_on, suffixes, merged)
    return [list(merged.columns), *rows_of(merged)]


def case(rng):
    key_count = rng.choice([1, 1, 2, 2, 3])
    lh, lrows, lkeys = side(rng, LEFT_NAMES, key_count)
    rh, rrows, rkeys = side(rng, RIGHT_NAMES, key_count)
    if rng.random() < 0.05:
        rkeys = rkeys[:-1] or rkeys + [rkeys[0]]
    same_keys = [lh[c] for c in lkeys] == [rh[c] for c in rkeys] and rng.random() < 0.5
    how = rng.choice([None, *HOWS])
    suffixes = rng.choice([None, *SUFFIXES])
    left = pd.DataFrame(lrows, columns=lh, dtype=object)
    right = pd.DataFrame(rrows, columns=rh, dtype=object)
    expected = answer(left, right, [lh[c] for c in lkeys], [rh[c] for c in rkeys], how or "inner", suffixes or ("_x", "_y"))
    written_suffixes = suffixes and "{" + ",".join(f'"{s}"' for s in suffixes) + "}"
    rest = args(None if same_keys else written_keys(rng, rh, rkeys), how and f'"{how.upper() if rng.random() < 0.2 else how}"', written_suffixes)
    return {"left": [lh, *lrows], "right": [rh, *rrows], "keys": written_keys(rng, lh, lkeys), "rest": rest, "expected": expected}


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
