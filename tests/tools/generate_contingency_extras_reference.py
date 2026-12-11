# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy==2.3.5", "scipy==1.18.1", "statsmodels==0.15.0", "pandas==3.0.5"]
# ///
"""Reference tables for CHISQ.CONTINGENCY's lambda_ and residuals and ANOVA2's effect sizes.

Writes tests/engine/fixtures/contingency-extras-reference.json, which
tests/engine/test_contingencyExtras.ts compares the engine against:
- CHISQ.CONTINGENCY(observed, correction, lambda_): scipy.stats.chi2_contingency(observed, correction,
  lambda_), with residuals TRUE followed by statsmodels' Table(observed, shift_zeros=False)
  resid_pearson and standardized_resids under their labels. A NaN statistic is #DIV/0! and an
  infinite one #NUM!, the whole answer.
- ANOVA2(table, rows_per_sample, TRUE): the ToolPak rows from statsmodels' anova_lm (typ=1) with
  partial eta squared, SS / (SS + the residual's SS), beside each effect.
Regenerate with:  uv run tests/tools/generate_contingency_extras_reference.py
"""

import json
import math
import random
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
import statsmodels.formula.api as smf
from scipy import stats
from statsmodels.stats.anova import anova_lm
from statsmodels.stats.contingency_tables import Table

SEED = 1497
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "contingency-extras-reference.json"
LETTERS = "ABCDEFGHIJ"
LAMBDAS = ["pearson", "log-likelihood", "freeman-tukey", "mod-log-likelihood", "neyman", "cressie-read"]
SOURCE_HEADER = ["Source of Variation", "SS", "df", "MS", "F", "P-value", "F crit"]
rng = random.Random(SEED)
tables = []


def num(value):
    value = float(value)
    if math.isnan(value):
        return "#DIV/0!"
    return repr(value) if math.isfinite(value) else "#NUM!"


def columns_of(grid):
    return [[row[c] for row in grid] for c in range(len(grid[0]))]


def ref(grid):
    return f"A1:{LETTERS[len(grid[0]) - 1]}{len(grid)}"


def quiet(call):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return call()


def contingency(grid, correction, lam, residuals):
    result = quiet(lambda: stats.chi2_contingency(np.array(grid, dtype=float), correction=correction, lambda_=lam))
    if not math.isfinite(result.statistic):
        return [[num(result.statistic)]]
    width = max(2, len(grid[0]))
    pad = lambda row: row + [""] * (width - len(row))
    rows = [pad(["statistic", num(result.statistic)]), pad(["pvalue", num(result.pvalue)]), pad(["dof", num(result.dof)])]
    rows += [pad(["expected_freq"])] + [pad([num(cell) for cell in row]) for row in result.expected_freq]
    if residuals:
        table = Table(np.array(grid, dtype=float), shift_zeros=False)
        rows += [pad(["resid_pearson"])] + [pad([num(cell) for cell in row]) for row in quiet(lambda: table.resid_pearson)]
        rows += [pad(["standardized_resids"])] + [pad([num(cell) for cell in row]) for row in quiet(lambda: table.standardized_resids)]
    return rows


def contingency_cases(grid):
    for lam in LAMBDAS:
        for correction in (True, False):
            for residuals in (False, True):
                formula = f'=CHISQ.CONTINGENCY({ref(grid)},{str(correction).upper()},"{lam}",{str(residuals).upper()})'
                tables.append({"formula": formula, "columns": columns_of(grid), "values": contingency(grid, correction, lam, residuals)})


def two_factor(grid, per_sample):
    width = len(grid[0])
    data = pd.DataFrame([{"y": grid[r][c], "A": r // per_sample, "B": c} for r in range(len(grid)) for c in range(width)])
    formula = "y ~ C(A)*C(B)" if per_sample > 1 else "y ~ C(A)+C(B)"
    frame = quiet(lambda: anova_lm(smf.ols(formula, data).fit(), typ=1))
    error = frame.iloc[-1]
    labels = ["Sample", "Columns", "Interaction"] if per_sample > 1 else ["Rows", "Columns"]
    rows = []
    for (_, row), label in zip(frame.iloc[:-1].iterrows(), labels):
        crit = stats.f.ppf(0.95, row["df"], error["df"])
        eta = row["sum_sq"] / (row["sum_sq"] + error["sum_sq"])
        rows.append([label, num(row["sum_sq"]), num(row["df"]), num(row["mean_sq"]), num(row["F"]), num(row["PR(>F)"]), num(crit), num(eta)])
    rows.append(["Within" if per_sample > 1 else "Error", num(error["sum_sq"]), num(error["df"]), num(error["mean_sq"]), "", "", "", ""])
    rows.append(["Total", num(frame["sum_sq"].sum()), num(frame["df"].sum()), "", "", "", "", ""])
    tables.append({"formula": f"=ANOVA2({ref(grid)},{per_sample},TRUE)", "columns": columns_of(grid), "values": [SOURCE_HEADER + ["partial eta squared"]] + rows})


FIXED = [
    [[12, 5], [3, 9]],
    [[10, 20, 30], [6, 9, 17]],
    [[0, 4, 7], [5, 3, 2], [8, 1, 6]],
]
for grid in FIXED:
    contingency_cases(grid)
for _ in range(6):
    rows, cols = rng.randint(2, 4), rng.randint(2, 4)
    contingency_cases([[rng.randint(1, 40) for _ in range(cols)] for _ in range(rows)])

for per_sample in (1, 2, 3):
    for _ in range(3):
        levels, width = rng.randint(2, 4), rng.randint(2, 4)
        two_factor([[round(rng.gauss(10 + c, 2), 2) for c in range(width)] for _ in range(levels * per_sample)], per_sample)

OUT.write_text(json.dumps({"seed": SEED, "tables": tables}, indent=2) + "\n")
print(f"{len(tables)} tables")
