# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference answers for a pivot's Show Values As and date grouping, from pandas itself.

Writes tests/engine/fixtures/pivot-options-reference.json, which tests/engine/test_pivotOptions.ts
draws each case's pivot from and compares cell by cell. Each case's source has Region, Product, Date
(an Excel date serial) and Sales columns, drawn from a fixed seed; Sales are positive, so no total is 0.

- A row or column field is a column, or a date grouped by pd.Grouper(key="Date", freq="YS"|"QS"|"MS"),
  a period with no row left out (the pivot draws only keys some row has), its label the year, "2024-Q1"
  or "2024-01".
- The table is groupby(row, column) aggregated, beside each row's total (groupby(row)), each column's
  total (groupby(column)) and the grand total, as the pivot's grand totals are its function over those rows.
- Shares divide that table: percentOfGrandTotal by the grand total; percentOfColumnTotal each column by
  its total (the row totals by the grand total); percentOfRowTotal each row by its total (the column
  totals by the grand total). Without a column field, a row's share of its own total is the row itself.

expected: one list per drawn row, its row key first, then the value under each column key and the
total; the last row is the totals, keyed null. A combination no row has is null (a blank cell).
Regenerate with:  uv run tests/tools/generate_pivot_options_reference.py
"""

import json
import random
from pathlib import Path

import numpy as np
import pandas as pd

SEED = 1490
CASES = 60
EPOCH = pd.Timestamp("1899-12-30")
FIRST_SERIAL = 44927  # 2023-01-01
LAST_SERIAL = 46022  # 2025-12-31
REGIONS = ["East", "North", "West"]
PRODUCTS = ["Coffee", "Tea"]
AGGREGATIONS = {"SUM": "sum", "AVERAGE": "mean", "COUNT": "count", "MAX": "max", "MIN": "min"}
SHOW_AS = [None, "percentOfGrandTotal", "percentOfColumnTotal", "percentOfRowTotal"]
FREQUENCIES = {"year": "YS", "quarter": "QS", "month": "MS"}
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "pivot-options-reference.json"


def label(stamp, group):
    if group == "year":
        return int(stamp.year)
    if group == "quarter":
        return f"{stamp.year}-Q{stamp.quarter}"
    return f"{stamp.year}-{stamp.month:02d}"


def source(rng):
    count = rng.randint(6, 30)
    return [[rng.choice(REGIONS), rng.choice(PRODUCTS), rng.randint(FIRST_SERIAL, LAST_SERIAL), rng.randint(1, 200)] for _ in range(count)]


def key_of(axis):
    """The groupby key of an axis field written as the pivot writes it, and how its keys are labelled."""
    if isinstance(axis, str):
        return axis, lambda key: key
    return pd.Grouper(key="Date", freq=FREQUENCIES[axis["group"]]), lambda key: label(key, axis["group"])


def grouped(frame, keys, how):
    """frame grouped by keys, Sales aggregated, groups with no row left out."""
    groups = frame.groupby(keys)["Sales"]
    sizes = groups.size()
    return groups.agg(how)[sizes > 0]


def shares(table, rows, columns, grand, show_as, has_columns):
    if show_as == "percentOfGrandTotal":
        return table / grand, rows / grand, columns / grand, 1.0
    if show_as == "percentOfColumnTotal":
        return table / columns, rows / grand, columns / columns, 1.0
    if show_as == "percentOfRowTotal":
        if not has_columns:
            return table, rows / rows, columns, 1.0
        return table.div(rows, axis=0), rows / rows, columns / grand, 1.0
    return table, rows, columns, grand


def cell(value):
    return None if pd.isna(value) else float(value)


def expected_table(frame, pivot, how):
    row_key, row_label = key_of(pivot["rows"][0])
    rows = grouped(frame, [row_key], how)
    grand = frame["Sales"].agg(how)
    if not pivot.get("columns"):
        _, row_totals, _, total = shares(rows, rows, rows, grand, pivot["values"][0].get("showAs"), False)
        body = [[row_label(key), cell(row_totals[key])] for key in rows.index]
        return body + [[None, cell(total)]]
    column_key, column_label = key_of(pivot["columns"][0])
    table = grouped(frame, [row_key, column_key], how).unstack()
    columns = grouped(frame, [column_key], how)
    table = table.reindex(index=rows.index, columns=columns.index)
    body, row_totals, column_totals, total = shares(table, rows, columns, grand, pivot["values"][0].get("showAs"), True)
    lines = [[row_label(key), *[cell(body.loc[key, column]) for column in columns.index], cell(row_totals[key])] for key in rows.index]
    header = [None, *[column_label(column) for column in columns.index], None]
    return [header, *lines, [None, *[cell(column_totals[column]) for column in columns.index], cell(total)]]


def axis(rng):
    if rng.random() < 0.5:
        return rng.choice(["Region", "Product"])
    return {"field": "Date", "group": rng.choice(list(FREQUENCIES))}


def pivot_case(rng):
    rows_field = axis(rng)
    columns = []
    if rng.random() < 0.6:
        others = [name for name in ["Region", "Product"] if name != rows_field]
        columns = [rng.choice(others) if isinstance(rows_field, dict) or rng.random() < 0.6 else {"field": "Date", "group": rng.choice(list(FREQUENCIES))}]
    function = rng.choice(list(AGGREGATIONS))
    value = {"field": "Sales", "function": function}
    show_as = rng.choice(SHOW_AS)
    if show_as is not None:
        value["showAs"] = show_as
    return {"rows": [rows_field], "columns": columns, "values": [value]}


def case(rng):
    data = source(rng)
    pivot = pivot_case(rng)
    frame = pd.DataFrame(data, columns=["Region", "Product", "Serial", "Sales"])
    frame["Date"] = EPOCH + pd.to_timedelta(frame["Serial"], unit="D")
    how = AGGREGATIONS[pivot["values"][0]["function"]]
    return {"data": [["Region", "Product", "Date", "Sales"], *data], "pivot": pivot, "expected": expected_table(frame, pivot, how)}


def main():
    rng = random.Random(SEED)
    np.random.seed(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
