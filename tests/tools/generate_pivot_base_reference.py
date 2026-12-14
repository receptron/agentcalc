# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.1.2", "numpy==2.5.5"]
# ///
"""Reference answers for a pivot value field shown against a base field, from pandas itself.

Writes tests/engine/fixtures/pivot-base-reference.json, which tests/engine/test_pivotBaseReference.ts
draws each case's pivot from and compares cell by cell. Each case's source has Region, Product, Date (an
Excel date serial) and Sales columns, drawn from a fixed seed; Sales are positive, so no base is 0.

- The pivot has one or two row fields and at most one column field, among Region, Product and the Date
  grouped by year. Every cell is the value field's function over the source rows matching the keys its row
  and column fix (a subtotal fixes the first, the grand total none).
- The base field is one of the row or column fields. A cell whose node on that field's axis fixes no item of
  it (a subtotal above it, the grand total) is None. Otherwise its line is the cells whose keys differ only in
  that field's item, under the same other-axis node; the items are the field's under the same outer keys,
  sorted, and the line is a Series over them, a missing cell NaN.
- runningTotalIn: Series.cumsum() (NaN stays NaN and adds nothing). differenceFrom: the Series less its
  value at the base item, Series.diff() for "(previous)", less Series.shift(-1) for "(next)";
  percentDifferenceFrom divides that by the base value. The base item's own cells are None, as Excel leaves
  them empty (pandas alone would give 0).

expected: one entry per drawn cell, its row node's keys, its column node's keys ([] the grand total) and
its value, None for a blank cell.
Regenerate with:  uv run tests/tools/generate_pivot_base_reference.py
"""

import json
import random
from pathlib import Path

import numpy as np
import pandas as pd

SEED = 14902
CASES = 60
EPOCH = pd.Timestamp("1899-12-30")
FIRST_SERIAL = 44927  # 2023-01-01
LAST_SERIAL = 46022  # 2025-12-31
REGIONS = ["East", "North", "West"]
PRODUCTS = ["Coffee", "Tea"]
AGGREGATIONS = {"SUM": "sum", "AVERAGE": "mean", "COUNT": "count", "MAX": "max", "MIN": "min"}
KINDS = ["runningTotalIn", "differenceFrom", "percentDifferenceFrom"]
YEAR = {"field": "Date", "group": "year"}
FIELDS = ["Region", "Product", "Year"]
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "pivot-base-reference.json"


def written(name):
    return YEAR if name == "Year" else name


def source(rng):
    count = rng.randint(6, 30)
    return [[rng.choice(REGIONS), rng.choice(PRODUCTS), rng.randint(FIRST_SERIAL, LAST_SERIAL), rng.randint(1, 200)] for _ in range(count)]


def plain(value):
    if value is None or pd.isna(value):
        return None
    return float(value)


def key_cell(value):
    return int(value) if isinstance(value, (int, np.integer)) else str(value)


def nodes(frame, fields):
    """An axis's nodes as key tuples: every prefix some row has, the grand total () included."""
    found = {()}
    for _, row in frame.iterrows():
        keys = tuple(row[field] for field in fields)
        found.update(keys[:level] for level in range(1, len(fields) + 1))
    return found


def cell_value(frame, how, row_fields, row_key, column_fields, column_key):
    mask = pd.Series(True, index=frame.index)
    for field, key in [*zip(row_fields, row_key), *zip(column_fields, column_key)]:
        mask &= frame[field] == key
    picked = frame.loc[mask, "Sales"]
    return picked.agg(how) if len(picked) > 0 else np.nan


def line_series(frame, how, pivot, row_key, column_key):
    """The base field's line through a cell: its value at each of the field's items under the same outer keys."""
    on_rows, level = pivot["on_rows"], pivot["level"]
    axis_fields = pivot["row_fields"] if on_rows else pivot["column_fields"]
    node = row_key if on_rows else column_key
    outer = frame
    for field, key in zip(axis_fields[: level - 1], node[: level - 1]):
        outer = outer[outer[field] == key]
    items = sorted(outer[axis_fields[level - 1]].unique())
    values = []
    for item in items:
        moved = node[: level - 1] + (item,) + node[level:]
        keys = (moved, column_key) if on_rows else (row_key, moved)
        values.append(cell_value(frame, how, pivot["row_fields"], keys[0], pivot["column_fields"], keys[1]))
    return pd.Series(values, index=items, dtype="float64"), node[level - 1]


def shown(frame, how, pivot, row_key, column_key):
    node = row_key if pivot["on_rows"] else column_key
    if len(node) < pivot["level"]:
        return None
    series, own = line_series(frame, how, pivot, row_key, column_key)
    if pivot["kind"] == "runningTotalIn":
        return plain(series.cumsum(skipna=True).where(series.notna())[own])
    base_item = pivot["base_item"]
    if base_item == "(previous)":
        base = series.shift(1)
    elif base_item == "(next)":
        base = series.shift(-1)
    else:
        if base_item not in series.index or base_item == own:
            return None
        base = pd.Series(series[base_item], index=series.index)
    difference = series - base
    return plain((difference / base if pivot["kind"] == "percentDifferenceFrom" else difference)[own])


def pivot_case(rng, frame):
    names = rng.sample(FIELDS, 3)
    row_fields = names[: rng.choice([1, 2])]
    column_fields = names[len(row_fields) : len(row_fields) + rng.choice([0, 1])]
    axis = [*row_fields, *column_fields]
    base_name = rng.choice(axis)
    on_rows = base_name in row_fields
    kind = rng.choice(KINDS)
    value = {"field": "Sales", "function": rng.choice(list(AGGREGATIONS)), "showAs": kind, "baseField": "Date" if base_name == "Year" else base_name}
    base_item = None
    if kind != "runningTotalIn":
        items = sorted(frame[base_name].unique())
        base_item = rng.choice(["(previous)", "(next)", key_cell(rng.choice(items))])
        value["baseItem"] = base_item
    pivot = {"rows": [written(name) for name in row_fields], "columns": [written(name) for name in column_fields], "values": [value]}
    level = (row_fields if on_rows else column_fields).index(base_name) + 1
    rule = {"row_fields": row_fields, "column_fields": column_fields, "on_rows": on_rows, "level": level, "kind": kind, "base_item": base_item}
    return pivot, rule


def case(rng):
    data = source(rng)
    frame = pd.DataFrame(data, columns=["Region", "Product", "Serial", "Sales"])
    frame["Year"] = (EPOCH + pd.to_timedelta(frame["Serial"], unit="D")).dt.year.astype(int)
    pivot, rule = pivot_case(rng, frame)
    how = AGGREGATIONS[pivot["values"][0]["function"]]
    expected = [
        {"row": [key_cell(key) for key in row_key], "column": [key_cell(key) for key in column_key], "value": shown(frame, how, rule, row_key, column_key)}
        for row_key in sorted(nodes(frame, rule["row_fields"]), key=str)
        for column_key in sorted(nodes(frame, rule["column_fields"]), key=str)
    ]
    return {"data": [["Region", "Product", "Date", "Sales"], *data], "pivot": pivot, "expected": expected}


def main():
    rng = random.Random(SEED)
    np.random.seed(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
