# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy==2.3.5", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference equivalence tests for TOST.

Writes tests/engine/fixtures/tost-reference.json, which tests/engine/test_tost.ts compares the engine
against: each "table" is the detail spill of statsmodels.stats.weightstats' ttost_ind (usevar
"pooled" or "unequal") or ttost_paired over the columns, the first of whose rows is TOST's plain answer.
Regenerate with:  uv run tests/tools/generate_tost_reference.py
"""

import json
from pathlib import Path

import numpy as np
from statsmodels.stats.weightstats import ttost_ind, ttost_paired

SEED = 1496
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "tost-reference.json"
rng = np.random.default_rng(SEED)
tables = []


def rows(result):
    pvalue, (t1, p1, df1), (t2, p2, _) = result
    return [["pvalue", repr(float(pvalue))], ["statistic_low", repr(float(t1))], ["pvalue_low", repr(float(p1))],
            ["statistic_upp", repr(float(t2))], ["pvalue_upp", repr(float(p2))], ["df", repr(float(df1))]]


def add(x, y, low, upp):
    span = f"A1:A{len(x)},B1:B{len(y)},{low!r},{upp!r}"
    columns = [[float(v) for v in x], [float(v) for v in y]]
    for type_, result in [(2, ttost_ind(x, y, low, upp)), (3, ttost_ind(x, y, low, upp, usevar="unequal"))]:
        tables.append({"formula": f"=TOST({span},{type_},TRUE)", "columns": columns, "values": rows(result)})
    if len(x) == len(y):
        tables.append({"formula": f"=TOST({span},1,TRUE)", "columns": columns, "values": rows(ttost_paired(x, y, low, upp))})


X = np.array([1.1, 2.3, 3.2, 4.8, 5.5, 6.1, 7.4, 8.9])
Y = np.array([2.5, 3.7, 4.1, 6.6, 7.2, 8.8, 9.5, 10.4])
add(X, Y, -1.0, 1.0)
add(X, Y, -2.5, 0.5)
for _ in range(14):
    n1, n2 = int(rng.integers(3, 30)), int(rng.integers(3, 30))
    if rng.random() < 0.4:
        n2 = n1
    x = np.round(rng.normal(10, rng.uniform(0.5, 4), n1), 3)
    y = np.round(rng.normal(10 + rng.normal(0, 1), rng.uniform(0.5, 4), n2), 3)
    width = float(np.round(rng.uniform(0.1, 3), 2))
    add(x, y, -width, float(np.round(width * rng.uniform(0.5, 1.5), 2)))

OUT.write_text(json.dumps({"seed": SEED, "tables": tables}, indent=2) + "\n")
print(f"{len(tables)} tables")
