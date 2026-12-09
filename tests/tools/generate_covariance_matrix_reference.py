# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference covariance matrices for COVMATRIX, from pandas itself: DataFrame.cov() (ddof=1, the
sample covariance) over tables drawn from a fixed seed, with blanks (NaN) among the values, and the
population covariance (ddof=0).

pandas applies ddof only to a table without NaN; with NaN it uses ddof=1 whatever is asked. The
population cases therefore ask pandas pair by pair, over the rows where both columns hold a number
(frame[[i, j]].dropna().cov(ddof=0)), which is what COVMATRIX computes for every pair.

NaN becomes "NaN": where pandas has nothing to divide by (fewer than two shared numbers for the
sample covariance, none for the population), the engine answers an error.

Writes tests/engine/fixtures/covmatrix-reference.json, which tests/engine/test_covMatrixReference.ts
compares the engine against at a relative error of 1e-9.
Regenerate with:  uv run tests/tools/generate_covariance_matrix_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
import random
from pathlib import Path

import pandas as pd

SEED = 20261209
CASES = 120
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "covmatrix-reference.json"


def number(rng):
    if rng.random() < 0.5:
        return rng.randint(-9, 9)
    return round(rng.uniform(-50, 50), rng.randint(0, 3))


def cell(value):
    return "NaN" if math.isnan(value) else float(value)


def table(rng):
    width, height = rng.randint(1, 4), rng.randint(1, 12)
    share = rng.choice([0, 0.15, 0.5])
    rows = [[None if rng.random() < share else number(rng) for _ in range(width)] for _ in range(height)]
    if rng.random() < 0.15:
        constant = number(rng)
        rows = [[constant] + row[1:] for row in rows]
    return rows


def population(frame):
    columns = range(frame.shape[1])
    return [[frame[[i, j]].dropna().cov(ddof=0).iloc[0, 1] if i != j else frame[[i]].dropna().cov(ddof=0).iloc[0, 0]
             for j in columns] for i in columns]


def cases_for(rng):
    rows = table(rng)
    frame = pd.DataFrame(rows, dtype=float)
    sample = frame.cov().values.tolist()
    return [
        {"arg": "", "values": rows, "expected": [[cell(value) for value in row] for row in sample]},
        {"arg": "FALSE", "values": rows, "expected": [[cell(value) for value in row] for row in population(frame)]},
    ]


def main():
    rng = random.Random(SEED)
    cases = []
    for _ in range(CASES):
        cases += cases_for(rng)
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
