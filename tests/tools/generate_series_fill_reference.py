# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference series for CUMSUM, CUMPROD, FILLNA and INTERPOLATE, from pandas itself: Series.cumsum(),
cumprod(), ffill(), bfill(), fillna(value) and interpolate() over columns drawn from a fixed seed.
NaN becomes "#N/A"; a blank among FILLNA's and INTERPOLATE's values is a missing point (NaN), and
CUMSUM's and CUMPROD's columns hold numbers only, since the engine refuses a gap in a running total.

Writes tests/engine/fixtures/series-fill-reference.json, which tests/engine/test_seriesFillReference.ts
compares the engine against at a relative error of 1e-9.
Regenerate with:  uv run tests/tools/generate_series_fill_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
import random
from pathlib import Path

import pandas as pd

SEED = 20261208
CASES = 100
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "series-fill-reference.json"
FACTORS = [0.5, 0.9, 1, 1.1, 1.25, -2, 3]


def number(rng):
    if rng.random() < 0.5:
        return rng.randint(-9, 9)
    return round(rng.uniform(-50, 50), rng.randint(0, 3))


def holed(rng, length):
    share = rng.choice([0, 0.2, 0.5, 0.9])
    return [None if rng.random() < share else number(rng) for _ in range(length)]


def cells(series):
    return [("#N/A" if math.isnan(value) else float(value)) for value in series]


def case_group(rng):
    length = rng.randint(1, 14)
    numbers = [number(rng) for _ in range(length)]
    factors = [rng.choice(FACTORS) for _ in range(length)]
    values = holed(rng, length)
    fill = number(rng)
    series = pd.Series(values, dtype=float)
    return [
        {"formula": "CUMSUM", "values": numbers, "expected": cells(pd.Series(numbers, dtype=float).cumsum())},
        {"formula": "CUMPROD", "values": factors, "expected": cells(pd.Series(factors, dtype=float).cumprod())},
        {"formula": "FILLNA", "arg": '"ffill"', "values": values, "expected": cells(series.ffill())},
        {"formula": "FILLNA", "arg": '"bfill"', "values": values, "expected": cells(series.bfill())},
        {"formula": "FILLNA", "arg": str(fill), "values": values, "expected": cells(series.fillna(fill))},
        {"formula": "INTERPOLATE", "values": values, "expected": cells(series.interpolate())},
    ]


def main():
    rng = random.Random(SEED)
    cases = [each for _ in range(CASES) for each in case_group(rng)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
