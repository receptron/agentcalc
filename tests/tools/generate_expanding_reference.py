# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference series for CUMMAX, CUMMIN, EXPANDING and ROLLING2, from pandas itself: Series.cummax(),
cummin(), expanding(min_periods).agg(...) and rolling(window, min_periods).corr(other) / .cov(other)
over columns drawn from a fixed seed. A NaN where the window holds fewer than min_periods points (as
pandas' own rolling/expanding count() with min_periods=0 says) is "#N/A"; any other NaN, where pandas has nothing to
divide by (the deviation of one point, the correlation of a constant window), is "NaN", which the
engine must answer as an error.

Writes tests/engine/fixtures/expanding-reference.json, which tests/engine/test_expandingReference.ts
compares the engine against at a relative error of 1e-9.
Regenerate with:  uv run tests/tools/generate_expanding_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
import random
from pathlib import Path

import pandas as pd

SEED = 20261210
CASES = 100
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "expanding-reference.json"
EXPANDING = {"AVERAGE": "mean", "SUM": "sum", "MAX": "max", "MIN": "min", "MEDIAN": "median", "STDEV": "std", "VAR": "var"}
PAIRED = {"CORREL": "corr", "COVARIANCE.S": "cov"}


def number(rng):
    if rng.random() < 0.5:
        return rng.randint(-9, 9)
    return round(rng.uniform(-50, 50), rng.randint(0, 2))


def cells(values, counts, min_periods):
    return [
        ("#N/A" if count < min_periods else "NaN") if math.isnan(value) else float(value)
        for value, count in zip(values, counts)
    ]


def expanding_case(rng, numbers):
    name = rng.choice(list(EXPANDING))
    min_periods = rng.randint(0, len(numbers) + 2)
    series = pd.Series(numbers, dtype=float)
    counts = series.expanding(min_periods=0).count()
    expected = cells(series.expanding(min_periods=min_periods).agg(EXPANDING[name]), counts, min_periods)
    return {"formula": "EXPANDING", "function": name, "minPeriods": min_periods, "values": numbers, "expected": expected}


def paired_case(rng, numbers, others):
    name = rng.choice(list(PAIRED))
    window = rng.randint(1, len(numbers) + 2)
    min_periods = rng.randint(0, window)
    series = pd.Series(numbers, dtype=float)
    counts = series.rolling(window, min_periods=0).count()
    values = getattr(series.rolling(window, min_periods=min_periods), PAIRED[name])(pd.Series(others, dtype=float))
    expected = cells(values, counts, min_periods)
    return {"formula": "ROLLING2", "function": name, "window": window, "minPeriods": min_periods, "values": numbers, "others": others, "expected": expected}


def case_group(rng):
    length = rng.randint(1, 14)
    numbers = [number(rng) for _ in range(length)]
    others = [number(rng) for _ in range(length)]
    series = pd.Series(numbers, dtype=float)
    return [
        {"formula": "CUMMAX", "values": numbers, "expected": [float(v) for v in series.cummax()]},
        {"formula": "CUMMIN", "values": numbers, "expected": [float(v) for v in series.cummin()]},
        expanding_case(rng, numbers),
        paired_case(rng, numbers, others),
    ]


def main():
    rng = random.Random(SEED)
    cases = [each for _ in range(CASES) for each in case_group(rng)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
