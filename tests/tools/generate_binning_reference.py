# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference bins for CUT and QCUT, from pandas itself: pd.cut(values, bins, right, labels=False)
and pd.qcut(values, q, labels=False) over columns drawn from a fixed seed. NaN becomes "#N/A", and a
case pandas raises on is "error". Columns mix whole numbers, decimals, repeats and blanks; edges and
fractions include two that coincide, a repeat among more, and falling ones. A single edge or fraction
is left out: pandas answers NaN for every value there, while the engine refuses a list that bounds no bin.

Writes tests/engine/fixtures/binning-reference.json, which tests/engine/test_binning.ts compares the
engine against (codes exactly, every error kind accepted where pandas raises).
Regenerate with:  uv run tests/tools/generate_binning_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
import random
from pathlib import Path

import pandas as pd

SEED = 20261208
CASES = 120
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "binning-reference.json"


def number(rng):
    if rng.random() < 0.5:
        return rng.randint(-9, 9)
    return round(rng.uniform(-50, 50), rng.randint(0, 3))


def column(rng):
    if rng.random() < 0.15:
        return [number(rng)] * rng.randint(1, 4)
    return [None if rng.random() < 0.1 else number(rng) for _ in range(rng.randint(1, 12))]


def edges(rng):
    shape = rng.random()
    if shape < 0.15:
        edge = rng.choice(range(-20, 21, 5))
        return [edge, edge]
    listed = sorted(rng.choice(range(-60, 61, 5)) for _ in range(rng.randint(2, 5)))
    return listed[::-1] if shape > 0.92 else listed


def fractions(rng):
    shape = rng.random()
    if shape < 0.2:
        fraction = rng.choice([0, 0.2, 0.5, 1])
        return [fraction, fraction]
    return sorted(rng.sample([0, 0.1, 0.25, 0.5, 0.75, 0.9, 1], rng.randint(2, 5)))


def cell(code):
    return "#N/A" if math.isnan(code) else int(code)


def answer(run):
    try:
        return [cell(code) for code in run()]
    except ValueError:
        return "error"


def case_group(rng):
    values = column(rng)
    series = pd.Series(values, dtype=float)
    count = rng.randint(1, 5)
    listed = edges(rng)
    right = rng.random() < 0.7
    q = rng.randint(1, 5)
    listed_fractions = fractions(rng)
    return [
        {"values": values, "function": "CUT", "bins": count, "right": True,
         "expected": answer(lambda: pd.cut(series, count, labels=False))},
        {"values": values, "function": "CUT", "bins": listed, "right": right,
         "expected": answer(lambda: pd.cut(series, listed, right=right, labels=False))},
        {"values": values, "function": "QCUT", "bins": q,
         "expected": answer(lambda: pd.qcut(series, q, labels=False))},
        {"values": values, "function": "QCUT", "bins": listed_fractions,
         "expected": answer(lambda: pd.qcut(series, listed_fractions, labels=False))},
    ]


def main():
    rng = random.Random(SEED)
    cases = [each for _ in range(CASES) for each in case_group(rng)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
