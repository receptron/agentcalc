# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "pandas==3.0.5", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for POISSON.REG and WLS, from statsmodels.

Writes tests/engine/fixtures/poisson-wls-reference.json, which tests/engine/test_poissonWls.ts
compares the engine against. POISSON.REG is `sm.GLM(y, X, family=sm.families.Poisson()).fit(tol=1e-13)`:
params, bse, tvalues (z), pvalues, conf_int(), llf, deviance, pearson_chi2, pseudo_rsquared() (Cox-Snell),
nobs, df_resid, df_model. The default tol of 1e-8 stops IRLS a step before the maximum, leaving the
standard errors off in the seventh digit; tol=1e-13 lets it reach the maximum both fits share, and a
second fit started there takes the errors at that maximum rather than at the step before it. WLS is
`sm.WLS(y, X, weights=w).fit()` in OLS's layout, Durbin-Watson over wresid as its summary computes it.
X is `sm.add_constant(x)` unless the case has no constant; a column collinear with the ones before it
is fitted without it, as LINEST leaves it out.
Regenerate with:  uv run tests/tools/generate_poisson_wls_reference.py
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
import statsmodels.api as sm
from statsmodels.stats.stattools import durbin_watson

SEED = 1412
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "poisson-wls-reference.json"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
T_HEADER = ["coef", "std err", "t", "P>|t|", "[0.025", "0.975]"]
Z_HEADER = ["coef", "std err", "z", "P>|z|", "[0.025", "0.975]"]
LEFT_OUT = "#N/A"
TIGHT = 1e-13

rng = random.Random(SEED)
cases = []


def num(value):
    value = float(value)
    if np.isnan(value):
        return "#NUM!"
    if np.isinf(value):
        return "#DIV/0!"
    return value


def design(columns, with_constant, dropped=()):
    exog = np.column_stack([c for i, c in enumerate(columns) if i not in dropped])
    return sm.add_constant(exog, has_constant="add") if with_constant else exog


def coefficient_rows(fit, names, with_constant, dropped):
    interval = fit.conf_int()
    rows, estimates = [], iter(range(len(fit.params)))
    labelled = (["const"] if with_constant else []) + names
    for position, name in enumerate(labelled):
        if with_constant and position == 0 or (position - (1 if with_constant else 0)) not in dropped:
            i = next(estimates)
            values = (fit.params[i], fit.bse[i], fit.tvalues[i], fit.pvalues[i], interval[i][0], interval[i][1])
            rows.append([name, *[num(v) for v in values]])
        else:
            rows.append([name, 0.0, 0.0, LEFT_OUT, LEFT_OUT, LEFT_OUT, LEFT_OUT])
    return rows


def labelled_rows(pairs):
    return [[label, num(value), *[""] * (len(T_HEADER) - 1)] for label, value in pairs]


def sheet(y, columns, extra=None, header=None):
    rows = [header] if header else []
    return rows + [[y[r], *[c[r] for c in columns], *([extra[r]] if extra else [])] for r in range(len(y))]


def flags(with_constant, header, summary):
    parts = ["TRUE" if with_constant else "FALSE", "TRUE" if header else "FALSE"]
    return ",".join(parts + ([] if summary else ["FALSE"]))


def add_poisson(y, columns, with_constant=True, header=False, summary=True):
    names = [f"v{i + 1}" if header else f"x{i + 1}" for i in range(len(columns))]
    model = sm.GLM(np.array(y, dtype=float), design(columns, with_constant), family=sm.families.Poisson())
    fit = model.fit(start_params=model.fit(tol=TIGHT).params, tol=TIGHT)
    y_name = "orders" if header else ""
    table = [[y_name, *Z_HEADER], *coefficient_rows(fit, names, with_constant, set())]
    if summary:
        table += labelled_rows(
            [
                ("Log-Likelihood", fit.llf),
                ("Deviance", fit.deviance),
                ("Pearson chi2", fit.pearson_chi2),
                ("Pseudo R-squ. (CS)", fit.pseudo_rsquared()),
                ("No. Observations", fit.nobs),
                ("Df Residuals", fit.df_resid),
                ("Df Model", fit.df_model),
            ]
        )
    rows = len(y) + (1 if header else 0)
    cases.append(
        {
            "formula": f"=POISSON.REG(A1:A{rows},B1:{LETTERS[len(columns)]}{rows},{flags(with_constant, header, summary)})",
            "rows": sheet(y, columns, header=[y_name, *names] if header else None),
            "expected": table,
        }
    )


def add_wls(y, columns, weights, with_constant=True, header=False, summary=True, dropped=()):
    names = [f"v{i + 1}" if header else f"x{i + 1}" for i in range(len(columns))]
    fit = sm.WLS(np.array(y, dtype=float), design(columns, with_constant, dropped), weights=np.array(weights, dtype=float)).fit()
    y_name = "sales" if header else ""
    table = [[y_name, *T_HEADER], *coefficient_rows(fit, names, with_constant, set(dropped))]
    if summary:
        table += labelled_rows(
            [
                ("R-squared", fit.rsquared),
                ("Adj. R-squared", fit.rsquared_adj),
                ("F-statistic", fit.fvalue),
                ("Prob (F-statistic)", fit.f_pvalue),
                ("Durbin-Watson", durbin_watson(fit.wresid)),
                ("No. Observations", fit.nobs),
                ("Df Residuals", fit.df_resid),
            ]
        )
    rows = len(y) + (1 if header else 0)
    width = len(columns)
    weight_column = LETTERS[width + 1]
    cases.append(
        {
            "formula": f"=WLS(A1:A{rows},B1:{LETTERS[width]}{rows},{weight_column}1:{weight_column}{rows},{flags(with_constant, header, summary)})",
            "rows": sheet(y, columns, weights, header=[y_name, *names, "w"] if header else None),
            "expected": table,
        }
    )


def regressors(n, width, low=-20, high=40):
    return [[round(rng.uniform(low, high), rng.choice([0, 1])) for _ in range(n)] for _ in range(width)]


def counts(columns):
    betas = [rng.uniform(-0.08, 0.08) for _ in columns]
    level = rng.uniform(0.5, 3)
    return [int(np.random.default_rng(rng.randint(0, 2**31)).poisson(np.exp(level + sum(b * c[r] for b, c in zip(betas, columns))))) for r in range(len(columns[0]))]


def response(columns, noise):
    betas = [round(rng.uniform(-3, 3), 2) for _ in columns]
    return [round(1.5 + sum(b * c[r] for b, c in zip(betas, columns)) + rng.gauss(0, noise * (1 + abs(columns[0][r]) / 10)), 2) for r in range(len(columns[0]))]


def weights_for(n):
    return [round(rng.choice([rng.uniform(0.1, 5), rng.randint(1, 9)]), 2) for _ in range(n)]


with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    add_poisson([2, 3, 6, 7, 8, 9, 10, 12, 15], [list(range(9))])
    add_poisson([2, 3, 6, 7, 8, 9, 10, 12, 15], [list(range(9))], summary=False)
    issue_y = [1.1, 2.3, 2.8, 4.5, 4.9, 6.8, 6.9, 9.6]
    add_wls(issue_y, [list(range(1, 9))], list(range(1, 9)))
    add_wls(issue_y, [list(range(1, 9))], list(range(1, 9)), with_constant=False)
    add_wls(issue_y, [list(range(1, 9))], list(range(1, 9)), summary=False)
    for _ in range(20):
        width = rng.randint(1, 3)
        columns = regressors(rng.randint(width + 6, 60), width, -10, 10)
        y = counts(columns)
        if sum(y) > 0:
            add_poisson(y, columns, with_constant=rng.random() < 0.8)
    for _ in range(2):
        columns = regressors(rng.randint(10, 25), 2, -10, 10)
        add_poisson(counts(columns), columns, header=True)
    for _ in range(20):
        width = rng.randint(1, 3)
        n = rng.randint(width + 4, 40)
        columns = regressors(n, width)
        add_wls(response(columns, rng.choice([0.5, 3, 20])), columns, weights_for(n), with_constant=rng.random() < 0.75)
    for _ in range(3):
        n = rng.randint(8, 25)
        first, second = regressors(n, 2)
        collinear = [a + b for a, b in zip(first, second)]
        add_wls(response([first, second], 3), [first, second, collinear], weights_for(n), dropped=[2])
    for _ in range(2):
        n = rng.randint(8, 20)
        columns = regressors(n, 2)
        add_wls(response(columns, 2), columns, weights_for(n), header=True)
    n = 12
    columns = regressors(n, 1)
    add_wls(response(columns, 2), columns, [0 if r % 4 == 0 else rng.randint(1, 5) for r in range(n)])

OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases -> {OUT}")
