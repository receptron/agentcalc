# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5"]
# ///
"""numpy's means and standard deviations down axis 0, as scikit-learn's PLS and CCA centre and scale a block:
mean = X.mean(axis=0), then (X - mean).std(axis=0, ddof=1). A one-column table is added pairwise and a wider one row by
row, so every kept table is one where that order changes a mean or a spread; the engine must match to the bit.

Run: uv run tests/tools/generate_numpy_axis_reference.py
"""

import json
import random
from functools import reduce
from pathlib import Path

import numpy as np

SEED = 59
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "numpy-axis-reference.json"
CASES_PER_WIDTH = 12
WIDTHS = [1, 2, 3]
# Past numpy's 128-value block, so its pairwise halving is reached too.
ROW_COUNTS = [3, 8, 9, 17, 130, 300]
MAGNITUDES = [2.0**52, 1e8, 1.0, 3.0, 1e-8, 0.1]

rng = random.Random(SEED)


def top_down(values):
    return reduce(lambda total, value: total + value, values, 0.0)


def pairwise(values):
    return float(np.add.reduce(np.ascontiguousarray(values, dtype=float)))


def statistics(table):
    """numpy's answers for the table, the way scikit-learn's _center_scale_xy asks for them."""
    means = table.mean(axis=0)
    return means, (table - means).std(axis=0, ddof=1)


def other_order(table):
    """The same statistics with each column added in the order numpy does not use at this width."""
    add = top_down if table.shape[1] == 1 else pairwise
    columns = [table[:, index] for index in range(table.shape[1])]
    means = [add(column) / len(column) for column in columns]
    centred = [column - mean for column, mean in zip(columns, means)]
    inner = [add(column) / len(column) for column in centred]
    spreads = [np.sqrt(add((column - mean) ** 2) / (len(column) - 1)) for column, mean in zip(centred, inner)]
    return means, spreads


def drawn_table(width):
    rows = rng.choice(ROW_COUNTS)
    return np.array([[rng.choice([1, -1]) * rng.choice(MAGNITUDES) * rng.randint(1, 3) for _ in range(width)] for _ in range(rows)])


def order_matters(table):
    means, spreads = statistics(table)
    others = other_order(table)
    return list(means) != list(others[0]) or list(spreads) != list(others[1])


def case(table):
    means, spreads = statistics(table)
    return {"table": table.tolist(), "means": means.tolist(), "spreads": spreads.tolist()}


A = 2.0**52
pinned = [np.array([[A]] * 4 + [[A + 2]] * 4), np.array([[A, float(index)] for index in range(4)] + [[A + 2, float(index)] for index in range(4)])]
cases = [case(table) for table in pinned]
for width in WIDTHS:
    kept = 0
    while kept < CASES_PER_WIDTH:
        table = drawn_table(width)
        if order_matters(table):
            cases.append(case(table))
            kept += 1
OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases to {OUT}")
