# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "pandas==3.0.5", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for OLS's cov_type, BREUSCHPAGAN.TEST and LJUNGBOX.TEST, from statsmodels.

Writes tests/engine/fixtures/regression-diagnostics-reference.json, which
tests/engine/test_regressionDiagnostics.ts compares the engine against. Each OLS case is
`sm.OLS(y, sm.add_constant(X)).fit().get_robustcov_results(cov_type)` (or without the constant):
params, bse, tvalues, pvalues, conf_int(), fvalue and f_pvalue (the robust Wald F), with r²,
adjusted r², Durbin-Watson, nobs and df_resid as the nonrobust fit. A column collinear with the ones
before it is fitted without that column, as LINEST leaves it out. Breusch-Pagan is
`het_breuschpagan(resid, add_constant(X), robust)` over the nonrobust fit's residuals; Ljung-Box is
`acorr_ljungbox(z, lags=lags, model_df=model_df)`. A NaN is "#NUM!".
Regenerate with:  uv run tests/tools/generate_regression_diagnostics_reference.py
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
import statsmodels.api as sm
from statsmodels.stats.diagnostic import acorr_ljungbox, het_breuschpagan
from statsmodels.stats.stattools import durbin_watson

SEED = 1406
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "regression-diagnostics-reference.json"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
HEADER = ["coef", "std err", "t", "P>|t|", "[0.025", "0.975]"]
LEFT_OUT = "#N/A"
COV_TYPES = ["HC0", "HC1", "HC2", "HC3"]

rng = random.Random(SEED)
ols_cases, bp_cases, lb_cases = [], [], []


def num(value):
    value = float(value)
    if np.isnan(value):
        return "#NUM!"
    if np.isinf(value):
        return "#DIV/0!"
    return value


def design(y, columns, with_constant, dropped=()):
    kept = [column for index, column in enumerate(columns) if index not in dropped]
    exog = np.column_stack(kept)
    return sm.add_constant(exog, has_constant="add") if with_constant else exog


def coefficient_row(name, fit, interval, i):
    values = (fit.params[i], fit.bse[i], fit.tvalues[i], fit.pvalues[i], interval[i][0], interval[i][1])
    return [name, *[num(v) for v in values]]


def robust_table(y, columns, with_constant, cov_type, names, y_name, dropped):
    plain = sm.OLS(np.array(y, dtype=float), design(y, columns, with_constant, dropped)).fit()
    fit = plain.get_robustcov_results(cov_type)
    interval = fit.conf_int()
    rows = [[y_name, *HEADER]]
    estimates = iter(range(len(fit.params)))
    if with_constant:
        rows.append(coefficient_row("const", fit, interval, next(estimates)))
    for index, name in enumerate(names):
        if index in dropped:
            rows.append([name, 0.0, 0.0, LEFT_OUT, LEFT_OUT, LEFT_OUT, LEFT_OUT])
            continue
        rows.append(coefficient_row(name, fit, interval, next(estimates)))
    blank = [""] * (len(HEADER) - 1)
    for label, value in [
        ("R-squared", plain.rsquared),
        ("Adj. R-squared", plain.rsquared_adj),
        ("F-statistic", fit.fvalue),
        ("Prob (F-statistic)", fit.f_pvalue),
        ("Durbin-Watson", durbin_watson(plain.resid)),
        ("No. Observations", plain.nobs),
        ("Df Residuals", plain.df_resid),
    ]:
        rows.append([label, num(value), *blank])
    return rows


def ranges(n, width, header):
    rows = n + (1 if header else 0)
    return f"A1:A{rows}", f"B1:{LETTERS[width]}{rows}"


def sheet_of(y, columns, header_row=None):
    sheet = [header_row] if header_row else []
    return sheet + [[y[row], *[column[row] for column in columns]] for row in range(len(y))]


def add_ols(y, columns, cov_type, with_constant=True, header=False, dropped=()):
    names = [f"v{i + 1}" for i in range(len(columns))] if header else [f"x{i + 1}" for i in range(len(columns))]
    y_name = "sales" if header else ""
    y_range, x_range = ranges(len(y), len(columns), header)
    constant = "TRUE" if with_constant else "FALSE"
    flag = "TRUE" if header else "FALSE"
    ols_cases.append(
        {
            "formula": f'=OLS({y_range},{x_range},{constant},{flag},"{cov_type}")',
            "rows": sheet_of(y, columns, [y_name, *names] if header else None),
            "expected": robust_table(y, columns, with_constant, cov_type, names, y_name, set(dropped)),
        }
    )


def add_bp(y, columns, robust):
    exog = design(y, columns, True)
    resid = sm.OLS(np.array(y, dtype=float), exog).fit().resid
    lm, lm_p, f, f_p = het_breuschpagan(resid, exog, robust=robust)
    y_range, x_range = ranges(len(y), len(columns), False)
    flag = "" if robust else ",FALSE"
    bp_cases.append(
        {
            "formula": f"=BREUSCHPAGAN.TEST({y_range},{x_range}{flag})",
            "rows": sheet_of(y, columns),
            "expected": [["LM statistic", num(lm)], ["LM p-value", num(lm_p)], ["F-statistic", num(f)], ["F p-value", num(f_p)]],
        }
    )


def add_lb(series, lags=None, model_df=0):
    frame = acorr_ljungbox(np.array(series, dtype=float), lags=lags, model_df=model_df)
    args = "" if lags is None else f",{lags}" + (f",{model_df}" if model_df else "")
    lb_cases.append(
        {
            "formula": f"=LJUNGBOX.TEST(A1:A{len(series)}{args})",
            "rows": [[value] for value in series],
            "expected": [["lag", "lb_stat", "lb_pvalue"]]
            + [[int(lag), num(row.lb_stat), num(row.lb_pvalue)] for lag, row in frame.iterrows()],
        }
    )


def regressors(n, width):
    return [[round(rng.uniform(-20, 40), rng.choice([0, 1])) for _ in range(n)] for _ in range(width)]


def heteroskedastic(columns, noise):
    n = len(columns[0])
    betas = [round(rng.uniform(-3, 3), 2) for _ in columns]
    spread = [noise * (1 + abs(columns[0][row]) / 10) for row in range(n)]
    return [round(1.5 + sum(b * c[row] for b, c in zip(betas, columns)) + rng.gauss(0, spread[row]), 2) for row in range(n)]


def series(n):
    phi = rng.uniform(-0.8, 0.8)
    values = [rng.gauss(0, 1)]
    for _ in range(n - 1):
        values.append(phi * values[-1] + rng.gauss(0, 1))
    return [round(10 + 5 * value, rng.choice([1, 2])) for value in values]


with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    issue_y = [1.1, 2.3, 2.8, 4.5, 4.9, 6.8, 6.9, 9.6]
    issue_x = [[1, 2, 3, 4, 5, 6, 7, 8]]
    for cov_type in COV_TYPES:
        add_ols(issue_y, issue_x, cov_type)
    add_bp(issue_y, issue_x, True)
    add_bp(issue_y, issue_x, False)
    add_lb([1, 3, 2, 5, 4, 6, 5, 8, 7, 9], 2)
    for _ in range(24):
        width = rng.randint(1, 3)
        n = rng.randint(width + 4, 40)
        columns = regressors(n, width)
        add_ols(heteroskedastic(columns, rng.choice([0.5, 3, 20])), columns, rng.choice(COV_TYPES), with_constant=rng.random() < 0.75)
    for _ in range(4):
        n = rng.randint(8, 25)
        first, second = regressors(n, 2)
        collinear = [a + b for a, b in zip(first, second)]
        add_ols(heteroskedastic([first, second], 3), [first, second, collinear], rng.choice(COV_TYPES), dropped=[2])
    for _ in range(2):
        columns = regressors(rng.randint(8, 20), 2)
        add_ols(heteroskedastic(columns, 2), columns, rng.choice(COV_TYPES), header=True)
    for _ in range(16):
        width = rng.randint(1, 3)
        n = rng.randint(width + 4, 50)
        columns = regressors(n, width)
        add_bp(heteroskedastic(columns, rng.choice([0.5, 3, 20])), columns, rng.random() < 0.6)
    for _ in range(16):
        n = rng.randint(8, 80)
        choice = rng.random()
        lags = None if choice < 0.25 else rng.randint(1, min(n - 1, 15))
        model_df = rng.randint(1, 3) if lags is not None and choice > 0.7 else 0
        add_lb(series(n), lags, model_df)

OUT.write_text(json.dumps({"seed": SEED, "cases": ols_cases + bp_cases + lb_cases}, indent=1) + "\n")
print(f"{len(ols_cases)} OLS, {len(bp_cases)} Breusch-Pagan, {len(lb_cases)} Ljung-Box cases -> {OUT}")
