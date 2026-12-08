# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for OLS, OLS.RESID and VIF, from statsmodels.

Writes tests/engine/fixtures/ols-reference.json, which tests/engine/test_ols.ts compares the engine
against at a relative error of 1e-9. Each case is `sm.OLS(y, sm.add_constant(X)).fit()` (or without
the constant): params, bse, tvalues, pvalues, conf_int(), rsquared, rsquared_adj, fvalue, f_pvalue,
nobs, df_resid, durbin_watson(resid) and resid; VIF is
statsmodels.stats.outliers_influence.variance_inflation_factor over add_constant(X).

A column collinear with the ones before it is left out as LINEST leaves it out (coefficient and
standard error 0, its t, p and interval #N/A); statsmodels' pseudo-inverse would instead spread the
fit over the collinear columns, so such a case is fitted by statsmodels without that column.
Regenerate with:  python3 tests/tools/generate_ols_reference.py
(or uv run tests/tools/generate_ols_reference.py)
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
import statsmodels.api as sm
from statsmodels.stats.outliers_influence import variance_inflation_factor
from statsmodels.stats.stattools import durbin_watson

SEED = 1085
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "ols-reference.json"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
HEADER = ["coef", "std err", "t", "P>|t|", "[0.025", "0.975]"]
LEFT_OUT = "#N/A"

rng = random.Random(SEED)
cases = []


def num(value):
    value = float(value)
    if np.isnan(value):
        return "#NUM!"
    if np.isinf(value):
        return "#DIV/0!"
    return value


def summary_table(y, columns, with_constant, names, y_name, dropped):
    kept = [column for index, column in enumerate(columns) if index not in dropped]
    exog = np.column_stack(kept) if kept else np.empty((len(y), 0))
    if with_constant:
        exog = sm.add_constant(exog, has_constant="add")
    fit = sm.OLS(np.array(y, dtype=float), exog).fit()
    interval = fit.conf_int()
    rows = [[y_name, *HEADER]]
    estimates = iter(range(len(fit.params)))
    if with_constant:
        i = next(estimates)
        rows.append(["const", *[num(v) for v in (fit.params[i], fit.bse[i], fit.tvalues[i], fit.pvalues[i], interval[i][0], interval[i][1])]])
    for index, name in enumerate(names):
        if index in dropped:
            rows.append([name, 0.0, 0.0, LEFT_OUT, LEFT_OUT, LEFT_OUT, LEFT_OUT])
            continue
        i = next(estimates)
        rows.append([name, *[num(v) for v in (fit.params[i], fit.bse[i], fit.tvalues[i], fit.pvalues[i], interval[i][0], interval[i][1])]])
    blank = [""] * len(HEADER)
    for label, value in [
        ("R-squared", fit.rsquared),
        ("Adj. R-squared", fit.rsquared_adj),
        ("F-statistic", fit.fvalue),
        ("Prob (F-statistic)", fit.f_pvalue),
        ("Durbin-Watson", durbin_watson(fit.resid)),
        ("No. Observations", fit.nobs),
        ("Df Residuals", fit.df_resid),
    ]:
        rows.append([label, num(value), *blank[1:]])
    return rows, [num(r) for r in fit.resid]


def vifs(columns):
    exog = sm.add_constant(np.column_stack(columns), has_constant="add")
    with np.errstate(divide="ignore"):
        return [num(variance_inflation_factor(exog, i + 1)) for i in range(len(columns))]


def ranges(n, width, header):
    rows = n + (1 if header else 0)
    y = f"A1:A{rows}"
    x = f"B1:{LETTERS[width]}{rows}"
    return y, x


def add(y, columns, with_constant=True, header=False, dropped=()):
    names = [f"x{i + 1}" for i in range(len(columns))]
    y_name = ""
    if header:
        names = [f"v{i + 1}" for i in range(len(columns))]
        y_name = "sales"
    table, resid = summary_table(y, columns, with_constant, names, y_name, set(dropped))
    y_range, x_range = ranges(len(y), len(columns), header)
    constant = "" if with_constant else ",FALSE"
    header_flag = ",TRUE" if header else ""
    if header and with_constant:
        constant = ",TRUE"
    sheet = [[y_name, *names]] if header else []
    sheet += [[y[row], *[column[row] for column in columns]] for row in range(len(y))]
    case = {
        "formula": f"=OLS({y_range},{x_range}{constant}{header_flag})",
        "rows": sheet,
        "expected": table,
        "residuals": {"formula": f"=OLS.RESID({y_range},{x_range}{constant})", "expected": resid} if not header else None,
        "vif": {"formula": f"=VIF({x_range})", "expected": vifs(columns)} if with_constant and not header and not dropped and len(columns) > 1 else None,
    }
    cases.append(case)


def regressors(n, width):
    return [[round(rng.uniform(-20, 40), rng.choice([0, 1])) for _ in range(n)] for _ in range(width)]


def response(columns, noise):
    n = len(columns[0])
    betas = [round(rng.uniform(-3, 3), 2) for _ in columns]
    return [round(1.5 + sum(b * c[row] for b, c in zip(betas, columns)) + rng.gauss(0, noise), 2) for row in range(n)]


with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    # The issue's example: x = 1..6, y = 2,1,4,3,6,5.
    add([2, 1, 4, 3, 6, 5], [[1, 2, 3, 4, 5, 6]])
    add([2, 1, 4, 3, 6, 5], [[1, 2, 3, 4, 5, 6]], with_constant=False)
    for _ in range(24):
        width = rng.randint(1, 4)
        n = rng.randint(width + 3, 40)
        columns = regressors(n, width)
        add(response(columns, rng.choice([0.5, 5, 40])), columns, with_constant=rng.random() < 0.75)
    for _ in range(4):
        n = rng.randint(6, 25)
        first, second = regressors(n, 2)
        collinear = [a + b for a, b in zip(first, second)]
        add(response([first, second], 3), [first, second, collinear], dropped=[2])
    for _ in range(3):
        columns = regressors(rng.randint(6, 20), 2)
        add(response(columns, 2), columns, header=True)

OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases -> {OUT}")
