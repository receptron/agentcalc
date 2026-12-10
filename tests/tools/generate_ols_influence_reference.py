# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "pandas==3.0.5", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for OLS.INFLUENCE, from statsmodels.

Writes tests/engine/fixtures/ols-influence-reference.json, which tests/engine/test_olsInfluence.ts
compares the engine against. Each case is `OLSInfluence(sm.OLS(y, X).fit()).summary_frame()` without
its dfb_ columns, under its header row, X `sm.add_constant(x)` unless the case has no constant. A
column collinear with the ones before it is fitted without it, as LINEST leaves it out.
Regenerate with:  uv run tests/tools/generate_ols_influence_reference.py
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
import statsmodels.api as sm
from statsmodels.stats.outliers_influence import OLSInfluence

SEED = 1485
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "ols-influence-reference.json"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
HEADER = ["cooks_d", "standard_resid", "hat_diag", "dffits_internal", "student_resid", "dffits"]

rng = random.Random(SEED)
cases = []


def num(value):
    value = float(value)
    return "#NUM!" if not np.isfinite(value) else value


def design(columns, with_constant, dropped=()):
    exog = np.column_stack([c for i, c in enumerate(columns) if i not in dropped])
    return sm.add_constant(exog, has_constant="add") if with_constant else exog


def frame(y, columns, with_constant, dropped):
    fit = sm.OLS(np.array(y, dtype=float), design(columns, with_constant, dropped)).fit()
    table = OLSInfluence(fit).summary_frame()[HEADER].to_numpy()
    return [HEADER, *[[num(v) for v in row] for row in table]]


def add(y, columns, with_constant=True, dropped=()):
    n, width = len(y), len(columns)
    constant = "" if with_constant else ",FALSE"
    cases.append(
        {
            "formula": f"=OLS.INFLUENCE(A1:A{n},B1:{LETTERS[width]}{n}{constant})",
            "rows": [[y[r], *[c[r] for c in columns]] for r in range(n)],
            "expected": frame(y, columns, with_constant, dropped),
        }
    )


def add_by_rows(y, columns):
    n, width = len(y), len(columns)
    cases.append(
        {
            "formula": f"=OLS.INFLUENCE(A1:{LETTERS[n - 1]}1,A2:{LETTERS[n - 1]}{width + 1})",
            "rows": [list(y), *[list(c) for c in columns]],
            "expected": frame(y, columns, True, ()),
        }
    )


def regressors(n, width, low=-20, high=40):
    return [[round(rng.uniform(low, high), rng.choice([0, 1])) for _ in range(n)] for _ in range(width)]


def response(columns, noise):
    betas = [round(rng.uniform(-3, 3), 2) for _ in columns]
    y = [1.5 + sum(b * c[r] for b, c in zip(betas, columns)) + rng.gauss(0, noise) for r in range(len(columns[0]))]
    if rng.random() < 0.5:
        y[rng.randrange(len(y))] += rng.choice([-1, 1]) * 8 * noise
    return [round(v, 2) for v in y]


with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    add([2, 5, 4, 9, 7, 12, 10, 15], [[1, 3, 4, 6, 8, 9, 11, 12]])
    add([2, 5, 4, 9, 7, 12, 10, 15], [[1, 3, 4, 6, 8, 9, 11, 12]], with_constant=False)
    for _ in range(24):
        width = rng.randint(1, 3)
        n = rng.randint(width + 4, 30)
        columns = regressors(n, width)
        add(response(columns, rng.choice([0.5, 3, 20])), columns, rng.random() < 0.8)
    for _ in range(3):
        n = rng.randint(8, 20)
        first, second = regressors(n, 2)
        collinear = [a + b for a, b in zip(first, second)]
        add(response([first, second], 3), [first, second, collinear], dropped=[2])
    for _ in range(2):
        n = rng.randint(8, 12)
        columns = regressors(n, 2)
        add_by_rows(response(columns, 2), columns)

OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases -> {OUT}")
