# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for LOGIT and LOGIT.PREDICT, from statsmodels.

Writes tests/engine/fixtures/logit-reference.json, which tests/engine/test_logit.ts compares the
engine against at a relative error of 1e-9. Each case is `sm.Logit(y, sm.add_constant(X)).fit()`
(or without the constant): params, bse, tvalues, pvalues, conf_int(), prsquared, llf, llnull,
llr_pvalue, nobs, df_resid and df_model, and predict() at new x.

statsmodels fits LL-Null by Nelder-Mead, which leaves it off in about the tenth digit, enough to move
the LLR p-value there. So LL-Null is statsmodels' Newton fit of the constant-only model at a tight
tolerance, and Pseudo R-squ. and the LLR p-value are computed from it as statsmodels computes them.

Data statsmodels cannot fit, perfectly or quasi-separated (it warns that the fit did not converge
or that the data are separated, and reports runaway coefficients), are recorded with the warning
statsmodels gave; LOGIT answers #NUM! for them.
Regenerate with:  python3 tests/tools/generate_logit_reference.py
(or uv run tests/tools/generate_logit_reference.py)
"""

import json
import math
import random
import warnings
from pathlib import Path

import numpy as np
import statsmodels.api as sm
from scipy import stats

SEED = 1094
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "logit-reference.json"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
HEADER = ["coef", "std err", "z", "P>|z|", "[0.025", "0.975]"]
NOT_FITTED = "#NUM!"

rng = random.Random(SEED)
cases = []
separated = []


def num(value):
    value = float(value)
    return NOT_FITTED if math.isnan(value) or math.isinf(value) else value


def fit(y, columns, with_constant):
    exog = np.column_stack(columns)
    if with_constant:
        exog = sm.add_constant(exog, has_constant="add")
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        result = sm.Logit(np.array(y, dtype=float), exog).fit(disp=0)
    trouble = sorted({type(w.message).__name__ for w in caught})
    return result, exog, trouble


def null_fit(y):
    return sm.Logit(np.array(y, dtype=float), np.ones(len(y))).fit(disp=0, tol=1e-14, maxiter=200).llf


def summary_table(result, y, with_constant, names, y_name):
    interval = result.conf_int()
    llnull = null_fit(y)
    llr_p = stats.chi2.sf(2 * (result.llf - llnull), result.df_model) if result.df_model > 0 else math.nan
    labels = (["const"] if with_constant else []) + names
    rows = [[y_name, *HEADER]]
    for i, label in enumerate(labels):
        values = (result.params[i], result.bse[i], result.tvalues[i], result.pvalues[i], interval[i][0], interval[i][1])
        rows.append([label, *[num(v) for v in values]])
    blank = [""] * (len(HEADER) - 1)
    for label, value in [
        ("Pseudo R-squ.", 1 - result.llf / llnull),
        ("Log-Likelihood", result.llf),
        ("LL-Null", llnull),
        ("LLR p-value", llr_p),
        ("No. Observations", result.nobs),
        ("Df Residuals", result.df_resid),
        ("Df Model", result.df_model),
    ]:
        rows.append([label, num(value), *blank])
    return rows


def sheet_and_ranges(y, columns, header, y_name, names, new_rows):
    first = 2 if header else 1
    last = first + len(y) - 1
    width = len(columns)
    sheet = [[y_name, *names]] if header else []
    sheet += [[y[row], *[column[row] for column in columns]] for row in range(len(y))]
    new_range = None
    if new_rows:
        left, right = LETTERS[width + 1], LETTERS[2 * width]
        for row, values in enumerate(new_rows):
            sheet[row + first - 1] += list(values)
        for row in sheet:
            row += [""] * (2 * width + 1 - len(row))
        new_range = f"{left}{first}:{right}{first + len(new_rows) - 1}"
    return sheet, f"A{first - 1 if header else 1}:A{last}", f"B{first - 1 if header else 1}:{LETTERS[width]}{last}", new_range


def add(y, columns, with_constant=True, header=False, new_rows=()):
    names = [f"v{i + 1}" for i in range(len(columns))] if header else [f"x{i + 1}" for i in range(len(columns))]
    y_name = "passed" if header else ""
    result, _, trouble = fit(y, columns, with_constant)
    sheet, y_range, x_range, new_range = sheet_and_ranges(y, columns, header, y_name, names, list(new_rows))
    flags = ("" if with_constant else ",FALSE") if not header else f",{str(with_constant).upper()},TRUE"
    case = {"formula": f"=LOGIT({y_range},{x_range}{flags})", "rows": sheet, "warnings": trouble}
    if trouble or not result.mle_retvals["converged"]:
        case["expected"] = [[NOT_FITTED]]
        separated.append(case)
        return
    case["expected"] = summary_table(result, y, with_constant, names, y_name)
    if new_range:
        exog_new = np.array(new_rows, dtype=float)
        if with_constant:
            exog_new = sm.add_constant(exog_new, has_constant="add")
        constant = "" if with_constant else ",FALSE"
        case["predict"] = {"formula": f"=LOGIT.PREDICT({y_range},{x_range},{new_range}{constant})", "expected": [num(p) for p in result.predict(exog_new)]}
    cases.append(case)


def regressors(n, width):
    return [[round(rng.uniform(-3, 5), rng.choice([0, 1, 2])) for _ in range(n)] for _ in range(width)]


def outcomes(columns):
    betas = [round(rng.uniform(-1.2, 1.2), 2) for _ in columns]
    intercept = round(rng.uniform(-1, 1), 2)
    etas = [intercept + sum(b * c[row] for b, c in zip(betas, columns)) for row in range(len(columns[0]))]
    return [1 if rng.random() < 1 / (1 + math.exp(-eta)) else 0 for eta in etas]


HOURS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 4, 4.25, 4.5, 4.75, 5, 5.5]
PASSED = [0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1]

# The issue's example (Wikipedia's hours studied and passed), with and without the constant.
add(PASSED, [HOURS], new_rows=[[1], [2], [3], [4], [5]])
add(PASSED, [HOURS], with_constant=False, new_rows=[[1], [4]])
add(PASSED, [HOURS], header=True)
# A far x whose fitted probability rounds to 1: no separation, and statsmodels fits it.
add(PASSED + [1], [HOURS + [60]])
while len(cases) < 30:
    width = rng.randint(1, 3)
    n = rng.randint(width + 8, 60)
    columns = regressors(n, width)
    y = outcomes(columns)
    if 0 < sum(y) < n:
        new_rows = [[c[row] + 0.5 for c in columns] for row in range(rng.randint(1, 4))]
        add(y, columns, with_constant=rng.random() < 0.8, new_rows=new_rows)
# Perfectly separated, and quasi-separated (both outcomes only where x is 5).
add([0, 0, 0, 0, 0, 1, 1, 1, 1, 1], [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]])
add([0, 0, 0, 0, 0, 1, 1, 1, 1], [[1, 2, 3, 4, 5, 5, 6, 7, 8]])
add([1, 1, 0, 0, 0, 1], [[1, 2, 3, 4, 5, 6], [2, 2, 0, 1, 0, 3]])
# Quasi-separated (both outcomes only where x is 2) at a scale where Newton's probabilities round to 0 or 1.
add([1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1], [[-1, 1, 2, 3, -1, -3, 4, -1.25, 2, -2.25, -2.75]])

assert len(separated) >= 3, [case["formula"] for case in separated]
OUT.write_text(json.dumps({"seed": SEED, "cases": cases, "separated": separated}, indent=1) + "\n")
print(f"{len(cases)} cases, {len(separated)} separated -> {OUT}")
