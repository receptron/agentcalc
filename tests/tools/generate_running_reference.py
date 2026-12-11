# /// script
# requires-python = ">=3.12"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Running totals and counts against pandas: writes tests/engine/fixtures/running-reference.json.

Run: uv run tests/tools/generate_running_reference.py

Each case is a column of keys and a column of amounts, and what pandas answers row by row for the
range from the first row to that row: Series.cumsum(), expanding().mean(), expanding().max(), and
groupby(keys).cumcount() + 1 (the count of the row's key so far).
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd

SEED = 20261211
CASES = 40
MAX_ROWS = 120
KEYS = ["north", "south", "east", "west", "k1", "k2"]
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "running-reference.json"


def amounts(rng, rows):
    kind = rng.integers(3)
    if kind == 0:
        return [int(v) for v in rng.integers(-1000, 1000, rows)]
    if kind == 1:
        return [round(float(v), 2) for v in rng.uniform(-500, 500, rows)]
    return [float(v) for v in rng.normal(0, 1e6, rows)]


def case(rng):
    rows = int(rng.integers(1, MAX_ROWS + 1))
    keys = [KEYS[int(i)] for i in rng.integers(len(KEYS), size=rows)]
    values = amounts(rng, rows)
    series = pd.Series(values, dtype="float64")
    return {
        "keys": keys,
        "amounts": values,
        "cumsum": series.cumsum().tolist(),
        "mean": series.expanding().mean().tolist(),
        "max": series.expanding().max().tolist(),
        "count": (pd.Series(keys).groupby(keys).cumcount() + 1).tolist(),
    }


def main():
    rng = np.random.default_rng(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"pandas": pd.__version__, "seed": SEED, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
