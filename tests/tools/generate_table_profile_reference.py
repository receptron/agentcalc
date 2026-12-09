# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference summaries for VALUECOUNTS, DESCRIBE and CORRMATRIX, from pandas itself:
Series.value_counts() (and normalize=True), DataFrame.describe() (and include="object" / "all") and
DataFrame.corr() (Pearson and Spearman) over tables drawn from a fixed seed, with blanks (NaN) among
the values.

DESCRIBE's include cases draw text columns of lower-case letters and mixed columns of letters and
numbers (pandas' object dtype), never a column of blanks only (an object column to pandas, a number
column to the engine). A cell that does not apply to its column's kind (a number column's top, a text
column's mean) is null, a blank in the engine; any other NaN is an error, as above.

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


INCLUDE_SEED = SEED + 1
INCLUDE_CASES = 60
LETTERS = ["a", "b", "c", "d"]
OBJECT_ROWS = {"unique", "top", "freq"}


def text_value(rng, mixed):
    return number(rng) if mixed and rng.random() < 0.4 else rng.choice(LETTERS)


def include_column(rng, height):
    kind = rng.choice(["number", "text", "mixed"])
    share = rng.choice([0, 0.2])
    draw = number if kind == "number" else (lambda r: text_value(r, kind == "mixed"))
    values = [None if rng.random() < share else draw(rng) for _ in range(height)]
    if all(value is None for value in values):
        values[0] = draw(rng)
    is_text = any(isinstance(value, str) for value in values)
    return values, is_text


def described_cell(label, value, is_text):
    applies = (label in OBJECT_ROWS) == is_text or label == "count"
    return cell(value) if applies else None


def include_cases(rng):
    height, width = rng.randint(1, 10), rng.randint(1, 4)
    columns = [include_column(rng, height) for _ in range(width)]
    frame = pd.DataFrame({at: pd.Series(values, dtype=object if is_text else float) for at, (values, is_text) in enumerate(columns)})
    rows = [[values[row] for values, _ in columns] for row in range(height)]
    cases = []
    for include in ["object", "all"]:
        kept = [is_text for _, is_text in columns if include == "all" or is_text]
        if not kept:
            continue
        described = frame.describe(include=include)
        expected = [[label] + [described_cell(label, value, is_text) for value, is_text in zip(described.loc[label], kept)]
                    for label in described.index]
        cases.append({"formula": "DESCRIBE", "arg": f',"{include}"', "values": rows, "expected": expected})
    return cases


def main():
    rng = random.Random(SEED)
    cases = []
    for _ in range(CASES):
        cases += value_count_cases(rng)
        cases += table_cases(rng)
    include_rng = random.Random(INCLUDE_SEED)
    for _ in range(INCLUDE_CASES):
        cases += include_cases(include_rng)
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
