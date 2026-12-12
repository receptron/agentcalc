# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for OLS's and WLS's cluster-robust and HAC covariances, from statsmodels.

Writes tests/engine/fixtures/cluster-hac-reference.json, which tests/engine/test_clusterHac.ts compares
the engine against. Cluster is `fit(cov_type="cluster", cov_kwds={"groups": g})` and HAC
`fit(cov_type="HAC", cov_kwds={"maxlags": L, "use_correction": c})`, both with statsmodels' default
use_t=False (z, normal p and interval); WLS's HC0-HC3 is `fit().get_robustcov_results(type)`, tested by
t as OLS's HC types are. Each table holds params, bse, the statistic, p, conf_int(), the robust Wald F
and its p, with r², adjusted r², Durbin-Watson (over wresid), nobs and df_resid of the plain fit. A
column collinear with the ones before it is fitted without that column, as LINEST leaves it out.
One deliberate departure: a cluster covariance has rank at most G - 1, so when the Wald F would test
more coefficients than that, statsmodels warns and tests fewer through a pseudo-inverse; the engine
answers that F and its p as #NUM! (as Stata leaves it missing), and so does this fixture.
Regenerate with:  uv run tests/tools/generate_cluster_hac_reference.py
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
import statsmodels.api as sm
from statsmodels.stats.stattools import durbin_watson

SEED = 1649
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "cluster-hac-reference.json"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
T_HEADER = ["coef", "std err", "t", "P>|t|", "[0.025", "0.975]"]
Z_HEADER = ["coef", "std err", "z", "P>|z|", "[0.025", "0.975]"]
LEFT_OUT = "#N/A"
HC_TYPES = ["HC0", "HC1", "HC2", "HC3"]

rng = random.Random(SEED)
cases = []


def num(value):
    if isinstance(value, str):
        return value
    value = float(value)
    if np.isnan(value):
        return "#NUM!"
    if np.isinf(value):
        return "#DIV/0!"
    return value


def design(columns, with_constant, dropped):
    exog = np.column_stack([column for index, column in enumerate(columns) if index not in dropped])
    return sm.add_constant(exog, has_constant="add") if with_constant else exog


def fitted(y, columns, weights, with_constant, dropped, cov):
    exog = design(columns, with_constant, dropped)
    endog = np.array(y, dtype=float)
    model = sm.OLS(endog, exog) if weights is None else sm.WLS(endog, exog, weights=np.array(weights, dtype=float))
    plain = model.fit()
    kind, argument = cov
    if kind == "cluster":
        return plain, model.fit(cov_type="cluster", cov_kwds={"groups": np.array(argument)})
    if kind == "hac":
        lags, corrected = argument
        return plain, model.fit(cov_type="HAC", cov_kwds={"maxlags": lags, "use_correction": corrected})
    return plain, plain.get_robustcov_results(kind)


def coefficient_row(name, fit, interval, i):
    values = (fit.params[i], fit.bse[i], fit.tvalues[i], fit.pvalues[i], interval[i][0], interval[i][1])
    return [name, *[num(v) for v in values]]


def table(y, columns, weights, with_constant, cov, names, y_name, dropped):
    plain, fit = fitted(y, columns, weights, with_constant, dropped, cov)
    interval = fit.conf_int()
    rows = [[y_name, *(T_HEADER if fit.use_t else Z_HEADER)]]
    estimates = iter(range(len(fit.params)))
    if with_constant:
        rows.append(coefficient_row("const", fit, interval, next(estimates)))
    for index, name in enumerate(names):
        if index in dropped:
            rows.append([name, 0.0, 0.0, LEFT_OUT, LEFT_OUT, LEFT_OUT, LEFT_OUT])
            continue
        rows.append(coefficient_row(name, fit, interval, next(estimates)))
    blank = [""] * (len(T_HEADER) - 1)
    tested = len(fit.params) - (1 if with_constant else 0)
    untestable = cov[0] == "cluster" and tested > len(set(cov[1])) - 1
    f_value, f_p = ("#NUM!", "#NUM!") if untestable else (fit.fvalue, fit.f_pvalue)
    for label, value in [
        ("R-squared", plain.rsquared),
        ("Adj. R-squared", plain.rsquared_adj),
        ("F-statistic", f_value),
        ("Prob (F-statistic)", f_p),
        ("Durbin-Watson", durbin_watson(plain.wresid)),
        ("No. Observations", plain.nobs),
        ("Df Residuals", plain.df_resid),
    ]:
        rows.append([label, num(value), *blank])
    return rows


def cov_args(cov, group_range):
    kind, argument = cov
    if kind == "cluster":
        return f'"cluster",{group_range}'
    if kind == "hac":
        lags, corrected = argument
        return f'"HAC:{lags}"' + (",TRUE" if corrected else "")
    return f'"{kind}"'


def add(y, columns, cov, weights=None, with_constant=True, header=False, dropped=()):
    names = [f"v{i + 1}" if header else f"x{i + 1}" for i in range(len(columns))]
    y_name = "sales" if header else ""
    rows = len(y) + (1 if header else 0)
    width = len(columns)
    extra = [] if weights is None else [weights]
    group_column = LETTERS[width + 1 + len(extra)]
    labels = cov[1] if cov[0] == "cluster" else [0] * len(y)
    sheet = [[y[r], *[c[r] for c in columns], *[e[r] for e in extra], labels[r]] for r in range(len(y))]
    if header:
        sheet.insert(0, [y_name, *names, *(["w"] if extra else []), "g"])
    constant = "TRUE" if with_constant else "FALSE"
    flag = "TRUE" if header else "FALSE"
    group_range = f"{group_column}1:{group_column}{rows}"
    x_range = f"B1:{LETTERS[width]}{rows}"
    if weights is None:
        formula = f"=OLS(A1:A{rows},{x_range},{constant},{flag},{cov_args(cov, group_range)})"
    else:
        w_column = LETTERS[width + 1]
        formula = f"=WLS(A1:A{rows},{x_range},{w_column}1:{w_column}{rows},{constant},{flag},TRUE,{cov_args(cov, group_range)})"
    cases.append({"formula": formula, "rows": sheet, "expected": table(y, columns, weights, with_constant, cov, names, y_name, set(dropped))})


def regressors(n, width):
    return [[round(rng.uniform(-20, 40), rng.choice([0, 1])) for _ in range(n)] for _ in range(width)]


def response(columns, noise, groups):
    n = len(columns[0])
    betas = [round(rng.uniform(-3, 3), 2) for _ in columns]
    shocks = {g: rng.gauss(0, noise * 2) for g in set(groups)}
    walk = [rng.gauss(0, noise)]
    for _ in range(n - 1):
        walk.append(0.6 * walk[-1] + rng.gauss(0, noise))
    return [round(1.5 + sum(b * c[r] for b, c in zip(betas, columns)) + shocks[groups[r]] + walk[r], 2) for r in range(n)]


def group_labels(n):
    count = rng.randint(2, max(2, min(9, n // 2)))
    style = rng.choice(["text", "number"])
    raw = [rng.randrange(count) for _ in range(n)]
    raw[:count] = range(count)
    return [f"s{g}" if style == "text" else 10 * g + 1 for g in raw]


def weights_for(n):
    return [round(rng.choice([rng.uniform(0.1, 5), rng.randint(1, 9)]), 2) for _ in range(n)]


def random_cov(n, groups):
    if rng.random() < 0.5:
        return ("cluster", groups)
    return ("hac", (rng.randint(0, min(6, n - 1)), rng.random() < 0.5))


with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    issue_y = [1.1, 2.3, 2.8, 4.5, 4.9, 6.8, 6.9, 9.6]
    issue_x = [[1, 2, 3, 4, 5, 6, 7, 8]]
    add(issue_y, issue_x, ("cluster", ["a", "a", "b", "b", "c", "c", "d", "d"]))
    add(issue_y, issue_x, ("hac", (4, False)))
    add(issue_y, issue_x, ("hac", (4, True)))
    add(issue_y, issue_x, ("hac", (0, False)))
    for _ in range(24):
        width = rng.randint(1, 3)
        n = rng.randint(width + 6, 45)
        columns = regressors(n, width)
        groups = group_labels(n)
        add(response(columns, rng.choice([0.5, 3, 20]), groups), columns, random_cov(n, groups), with_constant=rng.random() < 0.75)
    for _ in range(14):
        width = rng.randint(1, 3)
        n = rng.randint(width + 6, 45)
        columns = regressors(n, width)
        groups = group_labels(n)
        cov = rng.choice([random_cov(n, groups), (rng.choice(HC_TYPES), None)])
        add(response(columns, 3, groups), columns, cov, weights=weights_for(n), with_constant=rng.random() < 0.75)
    for _ in range(4):
        n = rng.randint(10, 25)
        first, second = regressors(n, 2)
        collinear = [a + b for a, b in zip(first, second)]
        groups = group_labels(n)
        add(response([first, second], 3, groups), [first, second, collinear], random_cov(n, groups), dropped=[2])
    for weights in [None, "w"]:
        n = rng.randint(10, 20)
        columns = regressors(n, 2)
        groups = group_labels(n)
        add(response(columns, 2, groups), columns, ("cluster", groups), weights=weights_for(n) if weights else None, header=True)

OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases -> {OUT}")
