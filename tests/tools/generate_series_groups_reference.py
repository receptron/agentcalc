# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference answers for the series functions' by argument and CUMCOUNT, from pandas itself:
groupby(keys, dropna=False, sort=False) then cumsum(), diff(periods), pct_change(periods),
shift(periods, fill_value), rank(method, ascending) and cumcount(ascending), over grouped columns drawn
from a fixed seed. NaN becomes "#N/A". A key of None is a blank cell, its own group as dropna=False
keeps it. Keys differ by more than case, since the engine compares text without regard to case.
A change from 0 is left out of PCTCHANGE's values, where pandas writes inf and the engine #DIV/0!.
RANKS' values hold blanks (pandas' NaN, ranked #N/A); the others hold numbers only, since the engine
refuses a gap in a running total or a change, and SHIFT moves a blank as a blank where pandas writes NaN.
Two key columns come with two points or more: CUMCOUNT reads a single row of keys as a row of points.

Writes tests/engine/fixtures/series-groups-reference.json, which tests/engine/test_seriesGroupsReference.ts
compares the engine against at a relative error of 1e-9.
Regenerate with:  uv run tests/tools/generate_series_groups_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
import random
from pathlib import Path

import pandas as pd

SEED = 20261209
CASES = 60
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "series-groups-reference.json"
KEYS = ["north", "south", "east", "west", None]
SECOND_KEYS = ["x", "y"]
METHODS = ["average", "min", "max", "first", "dense"]


def number(rng):
    if rng.random() < 0.5:
        return rng.randint(-4, 4)
    return round(rng.uniform(-50, 50), rng.randint(0, 3))


def nonzero(rng):
    value = number(rng)
    return value if value != 0 else 7


def cells(series):
    return [("#N/A" if isinstance(value, float) and math.isnan(value) else value) for value in series.tolist()]


def keys_table(rng, length, width):
    pools = [KEYS[: rng.randint(1, len(KEYS))], SECOND_KEYS]
    return [[rng.choice(pools[column]) for column in range(width)] for _ in range(length)]


def grouped(keys, values):
    width = len(keys[0])
    frame = pd.DataFrame({**{f"k{column}": [row[column] for row in keys] for column in range(width)}, "v": values})
    return frame.groupby([f"k{column}" for column in range(width)], dropna=False, sort=False)


def case_group(rng):
    width = rng.choice([1, 1, 2])
    length = rng.randint(width, 14)
    keys = keys_table(rng, length, width)
    numbers = [number(rng) for _ in range(length)]
    factors = [nonzero(rng) for _ in range(length)]
    holed = [None if rng.random() < 0.2 else number(rng) for _ in range(length)]
    periods = rng.choice([1, 1, 2, -1])
    fill = number(rng)
    method = rng.choice(METHODS)
    ascending = rng.random() < 0.5
    by = grouped(keys, numbers)["v"]
    by_holed = grouped(keys, pd.Series(holed, dtype=float))["v"]
    by_factors = grouped(keys, factors)["v"]
    asc = "TRUE" if ascending else "FALSE"
    return [
        {"formula": "CUMSUM", "args": [], "keys": keys, "values": numbers, "expected": cells(by.cumsum())},
        {"formula": "DIFF", "args": [str(periods)], "keys": keys, "values": numbers, "expected": cells(by.diff(periods))},
        {"formula": "PCTCHANGE", "args": [str(periods)], "keys": keys, "values": factors, "expected": cells(by_factors.pct_change(periods))},
        {"formula": "SHIFT", "args": [str(periods), str(fill)], "keys": keys, "values": numbers, "expected": cells(by.shift(periods, fill_value=fill))},
        {"formula": "RANKS", "args": [f'"{method}"', asc], "keys": keys, "values": holed, "expected": cells(by_holed.rank(method=method, ascending=ascending))},
        {"formula": "CUMCOUNT", "args": [asc], "keys": keys, "values": [], "expected": cells(grouped(keys, numbers).cumcount(ascending=ascending))},
    ]


def main():
    rng = random.Random(SEED)
    cases = [each for _ in range(CASES) for each in case_group(rng)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
