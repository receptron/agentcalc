# /// script
# requires-python = ">=3.12"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""APPEND against pandas' concat: writes tests/engine/fixtures/append-reference.json.

Run: uv run tests/tools/generate_append_reference.py

Each case is a list of tables (a header row, then rows; None is a blank cell), a join, and what
pd.concat(frames, join=join, ignore_index=True) answers: its header and rows (NaN as None), or
"error" where pandas raises.
"""

import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

SEED = 20261211
CASES = 200
NAMES = ["id", "name", "price", "qty", "date", "Name", "1", 1, "region", "note"]
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "append-reference.json"


def frame(table):
    header, *rows = table
    return pd.DataFrame(rows, columns=header, dtype=object) if rows else pd.DataFrame(columns=header, dtype=object)


def cell(value):
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return None
    return value.item() if isinstance(value, np.generic) else value


def answer(tables, join):
    try:
        result = pd.concat([frame(table) for table in tables], join=join, ignore_index=True)
    except Exception:  # pandas refuses to re-index a frame that repeats a label
        return "error"
    return [list(result.columns), *[[cell(value) for value in row] for row in result.itertuples(index=False)]]


def drawn_value(rng):
    kind = rng.random()
    if kind < 0.15:
        return None
    if kind < 0.6:
        return float(rng.integers(-50, 100))
    return str(rng.choice(["a", "b", "x y", "Z"]))


def drawn_table(rng, names):
    repeats = bool(rng.random() < 0.08)
    width = int(rng.integers(1, 5 if repeats else min(5, len(names) + 1)))
    header = [names[int(i)] for i in rng.choice(len(names), width, replace=repeats)]
    rows = [[drawn_value(rng) for _ in header] for _ in range(int(rng.integers(0, 5)))]
    return [header, *rows]


def drawn_case(rng):
    names = NAMES[: int(rng.integers(2, len(NAMES) + 1))]
    tables = [drawn_table(rng, names) for _ in range(int(rng.integers(1, 5)))]
    if rng.random() < 0.15:
        tables = [tables[0]] * len(tables)
    join = str(rng.choice(["outer", "inner"]))
    return {"tables": tables, "join": join, "expected": answer(tables, join)}


FIXED = [
    ([[["b", "a", "c"], [1, 2, 3]], [["c", "d", "b"], [4, 5, 6]]], "outer"),
    ([[["b", "a", "c"], [1, 2, 3]], [["c", "d", "b"], [4, 5, 6]], [["a", "b"], [7, 8]]], "inner"),
    ([[["a", "a"], [1, 2]], [["a", "a"], [3, 4]]], "outer"),
    ([[["a", "a"], [1, 2]], [["a", "b"], [3, 4]]], "outer"),
    ([[["x"], [1]], [["y"], [2]]], "inner"),
    ([[[1], [1]], [["1"], [2]]], "outer"),
    ([[["id", "qty"]], [["qty", "id"], [3, "k"]]], "outer"),
]


def main():
    rng = np.random.default_rng(SEED)
    cases = [{"tables": tables, "join": join, "expected": answer(tables, join)} for tables, join in FIXED]
    cases += [drawn_case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"pandas": "3.0.5", "seed": SEED, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
