# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference answers for TABLE.COMPARE with a tolerance, from pandas and numpy, over pairs of tables drawn from a fixed seed.

Each pair is an old and a new version of one table keyed on "id", whose values are mostly numbers, nudged by
rounding-sized noise, with blanks and text among them. The rows on one side only come from pandas'
merge(how="outer", indicator=True) as in generate_table_compare_reference.py. A value of a row both versions have
counts as changed when DataFrame.compare finds it changed and the pair is not two numbers that
numpy.isclose(old, new, rtol=rtol, atol=atol) calls close: |old - new| <= atol + rtol * |new|.

The formula is TABLE.COMPARE(old, new, "id", TRUE, atol[, rtol]); rtol left out is 0.

Writes tests/engine/fixtures/table-compare-tolerance-reference.json, which
tests/engine/test_tableCompareReference.ts compares the engine against exactly.
Regenerate with:  uv run tests/tools/generate_table_compare_tolerance_reference.py && yarn format
"""

import json
import random
from pathlib import Path

import numpy as np
import pandas as pd

SEED = 20261212
CASES = 200
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "table-compare-tolerance-reference.json"
VALUE_NAMES = ["a", "b"]
BASES = [0, 1, 100, -2.5, 1234.5678, 1e-9]
NOISE = [0, 0.004, -0.004, 0.01, 0.0100001, 0.02, 1e-10, 0.5, 1e-3]
OTHERS = [None, "x", "1"]
ATOLS = [0, 0.01, 0.005, 1e-8, 1]
RTOLS = [None, 0, 1e-5, 0.001, 0.1]


def value(rng):
    return rng.choice(OTHERS) if rng.random() < 0.15 else rng.choice(BASES)


def nudged(rng, old):
    """The new value: the old one moved by noise, or another value now and then."""
    if rng.random() < 0.15 or not isinstance(old, (int, float)):
        return value(rng)
    return old + rng.choice(NOISE) * rng.choice([1, abs(old) or 1])


def cell(frame, row, column):
    found = frame.at[row, column]
    return None if pd.isna(found) else found


def is_number(cell_value):
    return isinstance(cell_value, (int, float)) and not isinstance(cell_value, bool)


def is_close(old, new, atol, rtol):
    return is_number(old) and is_number(new) and bool(np.isclose(old, new, rtol=rtol, atol=atol))


def changed_values(merged, at, atol, rtol):
    """The values pandas' compare finds changed in a matched row, less those numpy calls close."""
    pair = merged.iloc[[at]]
    old = pair[[f"{name}__old" for name in VALUE_NAMES]].set_axis(VALUE_NAMES, axis=1).reset_index(drop=True)
    new = pair[[f"{name}__new" for name in VALUE_NAMES]].set_axis(VALUE_NAMES, axis=1).reset_index(drop=True)
    diff = old.compare(new, keep_shape=True, result_names=("old", "new"))
    found = [(name, cell(diff, 0, (name, "old")), cell(diff, 0, (name, "new"))) for name in VALUE_NAMES]
    return [(name, o, n) for name, o, n in found if not (o is None and n is None) and not is_close(o, n, atol, rtol)]


def answer(old, new, atol, rtol):
    merged = pd.merge(old, new, on=["id"], how="outer", indicator=True, suffixes=("__old", "__new"))
    rows = [["id", "status", "column", "old", "new"]]
    for at in range(len(merged)):
        key = cell(merged, at, "id")
        side = merged.at[at, "_merge"]
        if side != "both":
            rows.append([key, "removed" if side == "left_only" else "added", None, None, None])
            continue
        rows += [[key, "changed", name, o, n] for name, o, n in changed_values(merged, at, atol, 0 if rtol is None else rtol)]
    return rows


def case(rng):
    ids = rng.sample(range(1, 20), rng.randint(1, 6))
    old_rows = [[key, value(rng), value(rng)] for key in ids]
    new_rows = [[key, nudged(rng, a), nudged(rng, b)] for key, a, b in old_rows if rng.random() < 0.9]
    new_rows += [[key, value(rng), value(rng)] for key in rng.sample(range(20, 25), rng.randint(0, 1))]
    header = ["id", *VALUE_NAMES]
    old = pd.DataFrame(old_rows, columns=header, dtype=object)
    new = pd.DataFrame(new_rows, columns=header, dtype=object)
    atol, rtol = rng.choice(ATOLS), rng.choice(RTOLS)
    args = f'"id",TRUE,{atol!r}' + ("" if rtol is None else f",{rtol!r}")
    return {"left": [header, *old_rows], "right": [header, *new_rows], "args": args, "expected": answer(old, new, atol, rtol)}


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "numpy": np.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
