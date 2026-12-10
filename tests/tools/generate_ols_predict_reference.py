# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "pandas==3.0.5", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for OLS.PREDICT, from statsmodels.

Writes tests/engine/fixtures/ols-predict-reference.json, which tests/engine/test_olsPredict.ts
compares the engine against. Each case is `sm.OLS(y, X).fit().get_prediction(exog).summary_frame(alpha)`
under its header row, X `sm.add_constant(x)` unless the case has no constant. A column collinear with
the ones before it is fitted without it, as LINEST leaves it out, and left out of exog too. A case
without new_x predicts at X itself.
Regenerate with:  uv run tests/tools/generate_ols_predict_reference.py
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
import statsmodels.api as sm

SEED = 1482
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "ols-predict-reference.json"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
HEADER = ["mean", "mean_se", "mean_ci_lower", "mean_ci_upper", "obs_ci_lower", "obs_ci_upper"]

rng = random.Random(SEED)
cases = []


def num(value):
    value = float(value)
    return "#NUM!" if not np.isfinite(value) else value


def design(columns, with_constant, dropped=()):
    exog = np.column_stack([c for i, c in enumerate(columns) if i not in dropped])
    return sm.add_constant(exog, has_constant="add") if with_constant else exog


def frame(y, columns, points, alpha, with_constant, dropped):
    fit = sm.OLS(np.array(y, dtype=float), design(columns, with_constant, dropped)).fit()
    new_columns = [list(c) for c in zip(*points)]
    exog = design(new_columns, with_constant, dropped) if points else design(columns, with_constant, dropped)
    table = fit.get_prediction(exog).summary_frame(alpha=alpha)[HEADER].to_numpy()
    return [HEADER, *[[num(v) for v in row] for row in table]]


def arguments(n, width, points, alpha, with_constant):
    parts = [f"A1:A{n}", f"B1:{LETTERS[width]}{n}"]
    if points:
        first = LETTERS[width + 1]
        parts.append(f"{first}1:{LETTERS[width + width]}{len(points)}")
    elif alpha != 0.05 or not with_constant:
        parts.append("")
    if alpha != 0.05 or not with_constant:
        parts.append(repr(alpha))
    if not with_constant:
        parts.append("FALSE")
    return ",".join(parts)


def add(y, columns, points=(), alpha=0.05, with_constant=True, dropped=()):
    n, width = len(y), len(columns)
    rows = [[y[r], *[c[r] for c in columns], *(points[r] if r < len(points) else [""] * width)] for r in range(n)]
    cases.append(
        {
            "formula": f"=OLS.PREDICT({arguments(n, width, list(points), alpha, with_constant)})",
            "rows": rows,
            "expected": frame(y, columns, list(points), alpha, with_constant, dropped),
        }
    )


def add_by_rows(y, columns, points, alpha=0.05):
    n, width = len(y), len(columns)
    rows = [list(y), *[list(c) for c in columns], *[[p[i] for p in points] + [""] * (n - len(points)) for i in range(width)]]
    x_range = f"A2:{LETTERS[n - 1]}{width + 1}"
    new_range = f"A{width + 2}:{LETTERS[len(points) - 1]}{2 * width + 1}"
    cases.append(
        {
            "formula": f"=OLS.PREDICT(A1:{LETTERS[n - 1]}1,{x_range},{new_range},{alpha!r})",
            "rows": rows,
            "expected": frame(y, columns, points, alpha, True, ()),
        }
    )


def regressors(n, width, low=-20, high=40):
    return [[round(rng.uniform(low, high), rng.choice([0, 1])) for _ in range(n)] for _ in range(width)]


def response(columns, noise):
    betas = [round(rng.uniform(-3, 3), 2) for _ in columns]
    return [round(1.5 + sum(b * c[r] for b, c in zip(betas, columns)) + rng.gauss(0, noise), 2) for r in range(len(columns[0]))]


def new_points(width, count):
    return [[round(rng.uniform(-40, 80), 1) for _ in range(width)] for _ in range(count)]


with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    issue_x = [1, 3, 4, 6, 8, 9, 11, 12]
    issue_y = [2, 5, 4, 9, 7, 12, 10, 15]
    add(issue_y, [issue_x], [[20]])
    add(issue_y, [issue_x])
    add(issue_y, [issue_x], [[20], [0], [-5]], alpha=0.1)
    add(issue_y, [issue_x], [[20], [6.5]], with_constant=False)
    for _ in range(24):
        width = rng.randint(1, 3)
        n = rng.randint(width + 3, 30)
        columns = regressors(n, width)
        add(response(columns, rng.choice([0.5, 3, 20])), columns, new_points(width, rng.randint(1, min(n, 6))), rng.choice([0.05, 0.1, 0.01, 0.2]), rng.random() < 0.8)
    for _ in range(3):
        n = rng.randint(8, 20)
        first, second = regressors(n, 2)
        collinear = [a + b for a, b in zip(first, second)]
        points = [[a, b, a + b] for a, b in new_points(2, 3)]
        add(response([first, second], 3), [first, second, collinear], points, dropped=[2])
    for _ in range(2):
        n = rng.randint(8, 12)
        columns = regressors(n, 2)
        add_by_rows(response(columns, 2), columns, new_points(2, 3), 0.1)

OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases -> {OUT}")
