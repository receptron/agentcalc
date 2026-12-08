# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference summaries for VALUECOUNTS, DESCRIBE and CORRMATRIX, from pandas itself:
Series.value_counts() (and normalize=True), DataFrame.describe() and DataFrame.corr() (Pearson and
Spearman) over tables drawn from a fixed seed, with blanks (NaN) among the values.

NaN becomes "NaN": where pandas has nothing to divide by, the engine answers an error (DESCRIBE's std
of one number and a column without numbers, CORRMATRIX of a column that never varies), as its README
says. VALUECOUNTS' values are whole numbers, decimals and lower-case letters, since the engine groups
text without regard to case where pandas does not.

Writes tests/engine/fixtures/table-profile-reference.json, which tests/engine/test_tableProfileReference.ts
compares the engine against at a relative error of 1e-9.
Regenerate with:  uv run tests/tools/generate_table_profile_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
import random
from pathlib import Path

import pandas as pd

SEED = 20261208
CASES = 80
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "table-profile-reference.json"
POOL = [1, 2, 3, 2.5, "a", "b", "c"]


def number(rng):
    if rng.random() < 0.5:
        return rng.randint(-9, 9)
    return round(rng.uniform(-50, 50), rng.randint(0, 3))


def cell(value):
    if isinstance(value, str):
        return value
    return "NaN" if math.isnan(value) else float(value)


def table(rng):
    width, height = rng.randint(1, 4), rng.randint(1, 12)
    share = rng.choice([0, 0.15, 0.5])
    rows = [[None if rng.random() < share else number(rng) for _ in range(width)] for _ in range(height)]
    if rng.random() < 0.15:
        constant = number(rng)
        rows = [[constant] + row[1:] for row in rows]
    return rows


def value_count_cases(rng):
    values = [None if rng.random() < 0.2 else rng.choice(POOL) for _ in range(rng.randint(1, 12))]
    counted = pd.Series(values, dtype=object)
    if not counted.notna().any():
        return []
    column = [[value] for value in values]
    return [
        {"formula": "VALUECOUNTS", "values": column,
         "expected": [[cell(key), int(count)] for key, count in counted.value_counts().items()]},
        {"formula": "VALUECOUNTS", "arg": "TRUE", "values": column,
         "expected": [[cell(key), float(share)] for key, share in counted.value_counts(normalize=True).items()]},
    ]


def table_cases(rng):
    rows = table(rng)
    frame = pd.DataFrame(rows, dtype=float)
    described = frame.describe()
    cases = [{"formula": "DESCRIBE", "values": rows,
              "expected": [[label] + [cell(value) for value in described.loc[label]] for label in described.index]}]
    for method in ["pearson", "spearman"]:
        correlated = frame.corr(method=method)
        cases.append({"formula": "CORRMATRIX", "arg": f'"{method}"', "values": rows,
                      "expected": [[cell(value) for value in row] for row in correlated.values.tolist()]})
    return cases


def main():
    rng = random.Random(SEED)
    cases = []
    for _ in range(CASES):
        cases += value_count_cases(rng)
        cases += table_cases(rng)
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
