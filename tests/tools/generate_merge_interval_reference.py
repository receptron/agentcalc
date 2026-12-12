# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.1.2"]
# ///
"""Reference answers for MERGE.INTERVAL, from pandas itself: left.merge(right, how="cross") filtered by
the interval condition with DataFrame.query, and how="left" restored through merge's indicator.

Tables are object dtype: the value column holds whole numbers, a few halves on a bound, and blanks;
the right table's lo and hi hold whole numbers and blanks (a blank bound is unbounded, written to pandas
as -inf / inf). A few cases put text in one of the columns (pandas refuses to compare it: #VALUE!) or
a lo above its hi (refused by MERGE.INTERVAL's rule: #VALUE!). Clashing headers take _x and _y.
Non-overlapping, bounded intervals are checked a second way with IntervalIndex.get_indexer.

Writes tests/engine/fixtures/table-merge-interval-reference.json, which
tests/engine/test_tableMergeIntervalReference.ts compares the engine against exactly.
Regenerate with:  uv run tests/tools/generate_merge_interval_reference.py && yarn format
"""

import json
import math
import random
from pathlib import Path

import pandas as pd

SEED = 1671
CASES = 200
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "table-merge-interval-reference.json"
LEFT_NAMES = ["id", "qty", "note", "tier"]
RIGHT_NAMES = ["tier", "min", "max", "rate"]
CLOSED = ["left", "right", "both", "neither"]
CONDITIONS = {
    "left": "lo <= x < hi",
    "right": "lo < x <= hi",
    "both": "lo <= x <= hi",
    "neither": "lo < x < hi",
}
SPREAD = 12
TALLEST = 6


def left_side(rng):
    others = rng.sample(["id", "note", "tier"], rng.randint(0, 3))
    header = ["qty", *others]
    rng.shuffle(header)
    rows = []
    for r in range(rng.randint(0, TALLEST)):
        row = []
        for name in header:
            if name == "qty":
                pick = rng.random()
                row.append(None if pick < 0.1 else rng.randint(0, SPREAD) + (0.5 if pick > 0.9 else 0))
            else:
                row.append(f"{name}{r}")
        rows.append(row)
    return header, rows


def bounds(rng):
    lo = rng.randint(0, SPREAD)
    hi = lo + rng.randint(0, 5)
    if rng.random() < 0.02:
        lo, hi = hi + 1, lo
    return (None if rng.random() < 0.12 else lo), (None if rng.random() < 0.12 else hi)


def right_side(rng):
    others = rng.sample(["tier", "rate"], rng.randint(0, 2))
    header = ["min", "max", *others]
    rng.shuffle(header)
    rows = []
    for r in range(rng.randint(0, TALLEST)):
        lo, hi = bounds(rng)
        row = []
        for name in header:
            row.append(lo if name == "min" else hi if name == "max" else f"{name}{r}")
        rows.append(row)
    return header, rows


def spoiled(rng, lh, lrows, rh, rrows):
    """Now and then a text cell in the value, lo or hi column."""
    if rng.random() > 0.06:
        return
    table, header, name = rng.choice([(lrows, lh, "qty"), (rrows, rh, "min"), (rrows, rh, "max")])
    if table:
        table[rng.randrange(len(table))][header.index(name)] = "c"


def numeric(value, blank):
    return blank if value is None else value


def refused(lh, lrows, rh, rrows):
    values = [row[lh.index("qty")] for row in lrows]
    los = [row[rh.index("min")] for row in rrows]
    his = [row[rh.index("max")] for row in rrows]
    if any(isinstance(v, str) for v in [*values, *los, *his]):
        return True
    return any(lo is not None and hi is not None and lo > hi for lo, hi in zip(los, his))


def answer(lh, lrows, rh, rrows, how, closed):
    if refused(lh, lrows, rh, rrows):
        return "#VALUE!"
    left = pd.DataFrame(lrows, columns=lh, dtype=object).assign(__row=range(len(lrows)))
    right = pd.DataFrame(rrows, columns=rh, dtype=object)
    crossed = left.merge(right, how="cross")
    x = crossed["qty"].map(lambda v: math.nan if v is None else float(v))
    lo = crossed["min"].map(lambda v: -math.inf if v is None else float(v))
    hi = crossed["max"].map(lambda v: math.inf if v is None else float(v))
    frame = pd.DataFrame({"x": x.astype(float), "lo": lo.astype(float), "hi": hi.astype(float)})
    matched = crossed[frame.eval(CONDITIONS[closed]).to_numpy(dtype=bool)] if len(crossed) else crossed
    names = [name for name in crossed.columns if name != "__row"]
    if how == "left":
        right_part = matched[["__row", *crossed.columns[len(left.columns):]]]
        restored = left.merge(right_part, on="__row", how="left", indicator=True)
        assert set(restored["_merge"]) <= {"both", "left_only"}
        matched = restored.drop(columns=["_merge"])
        matched.columns = list(crossed.columns)
    result = matched[names]
    body = result.astype(object).where(result.notna(), None).values.tolist()
    return [names, *body]


def cross_check(lh, lrows, rh, rrows, closed, expected):
    """For bounded, non-overlapping intervals: IntervalIndex.get_indexer must pick the same right rows."""
    los = [row[rh.index("min")] for row in rrows]
    his = [row[rh.index("max")] for row in rrows]
    if expected == "#VALUE!" or None in los or None in his or not rrows:
        return
    index = pd.IntervalIndex.from_arrays([float(v) for v in los], [float(v) for v in his], closed=closed)
    if index.is_overlapping:
        return
    values = [row[lh.index("qty")] for row in lrows]
    found = index.get_indexer([math.nan if v is None else float(v) for v in values])
    count = sum(1 for at in found if at >= 0)
    assert count == len(expected) - 1, (lrows, rrows, closed)


def written(rng, header, name):
    return str(header.index(name) + 1) if rng.random() < 0.3 else f'"{name}"'


def case(rng):
    lh, lrows = left_side(rng)
    rh, rrows = right_side(rng)
    spoiled(rng, lh, lrows, rh, rrows)
    how = rng.choice(["inner", "left"])
    closed = rng.choice([None, *CLOSED])
    expected = answer(lh, lrows, rh, rrows, how, closed or "left")
    if how == "inner":
        cross_check(lh, lrows, rh, rrows, closed or "left", expected)
    parts = [written(rng, lh, "qty"), written(rng, rh, "min"), written(rng, rh, "max"), f'"{how.upper() if rng.random() < 0.2 else how}"']
    if closed:
        parts.append(f'"{closed}"')
    return {"left": [lh, *lrows], "right": [rh, *rrows], "rest": ",".join(parts), "expected": expected}


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
