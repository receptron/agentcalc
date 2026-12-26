# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "pandas==3.0.5", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for GLM, from statsmodels.

Writes tests/engine/fixtures/glm-reference.json, which tests/engine/test_glm.ts compares the engine
against. Each case is `sm.GLM(endog, X, family=F(link)).fit(tol=1e-13)`, refitted from its own
parameters (REFITS times) as generate_poisson_wls_reference.py does: params, bse, tvalues (z), pvalues, conf_int(),
llf, deviance, pearson_chi2, pseudo_rsquared() (Cox-Snell), nobs, df_resid, df_model and scale. A
binomial with trials has endog `column_stack([successes, trials - successes])`. X is
`sm.add_constant(x)` unless the case has no constant. Where IRLS swings around the maximum without
settling (statsmodels warns that it did not converge), the case takes IRLS from the maximum
`fit(method="newton")` finds; a case where neither converges, or whose maximum puts a fitted mean on
the edge of the family's range, is left out.
Regenerate with:  uv run tests/tools/generate_glm_reference.py
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
import statsmodels.api as sm

SEED = 1491
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "glm-reference.json"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
Z_HEADER = ["coef", "std err", "z", "P>|z|", "[0.025", "0.975]"]
TIGHT = 1e-13
# IRLS takes its covariance from the weights one step before the fit; refitting from the fit
# moves that step onto the maximum, for links whose IRLS settles slowly.
REFITS = 10
# A fitted mean this close to the edge of its family's range is a maximum on that edge, not inside it.
EDGE = 1e-6
L = sm.families.links
LINKS = {"identity": L.Identity, "log": L.Log, "inverse": L.InversePower, "logit": L.Logit, "probit": L.Probit, "cloglog": L.CLogLog}

rng = random.Random(SEED)
cases = []


def num(value):
    value = float(value)
    if np.isnan(value):
        return "#NUM!"
    return "#DIV/0!" if np.isinf(value) else value


def family(name, link, alpha):
    made = LINKS[link]()
    if name == "negativebinomial":
        return sm.families.NegativeBinomial(made, alpha=alpha)
    return {"gaussian": sm.families.Gaussian, "binomial": sm.families.Binomial, "poisson": sm.families.Poisson, "gamma": sm.families.Gamma}[name](made)


def table(fit, names, with_constant, y_name, summary):
    interval = fit.conf_int()
    labels = (["const"] if with_constant else []) + names
    rows = [[y_name, *Z_HEADER]]
    for i, label in enumerate(labels):
        rows.append([label, *[num(v) for v in (fit.params[i], fit.bse[i], fit.tvalues[i], fit.pvalues[i], interval[i][0], interval[i][1])]])
    if summary:
        pairs = [
            ("Log-Likelihood", fit.llf),
            ("Deviance", fit.deviance),
            ("Pearson chi2", fit.pearson_chi2),
            ("Pseudo R-squ. (CS)", fit.pseudo_rsquared()),
            ("No. Observations", fit.nobs),
            ("Df Residuals", fit.df_resid),
            ("Df Model", fit.df_model),
            ("Scale", fit.scale),
        ]
        rows += [[label, num(value), *[""] * (len(Z_HEADER) - 1)] for label, value in pairs]
    return rows


def interior(fit, name):
    mu = np.asarray(fit.mu)
    if name == "binomial":
        return bool(np.all((mu > EDGE) & (mu < 1 - EDGE)))
    return name == "gaussian" or bool(np.all(mu > EDGE))


def maximum(model):
    """IRLS refitted from its own fit; where IRLS swings without settling, IRLS from Newton's maximum.
    None when neither converges, or the maximum puts a mean at the edge of the family's range."""
    name = model.family.__class__.__name__.lower()
    fit = model.fit(tol=TIGHT)
    for _ in range(REFITS):
        # A mean on the range's edge is no interior maximum, and statsmodels refuses it as a start (its deviance is NaN).
        if not interior(fit, name):
            return None
        fit = model.fit(start_params=fit.params, tol=TIGHT)
    if not fit.converged:
        try:
            newton = model.fit(method="newton", maxiter=500, tol=TIGHT)
        except np.linalg.LinAlgError:
            return None
        if not newton.mle_retvals.get("converged"):
            return None
        fit = model.fit(start_params=newton.params, tol=TIGHT)
    return fit if fit.converged and interior(fit, name) else None


def flag(value):
    return "TRUE" if value else "FALSE"


def add(name, y, columns, link, with_constant=True, header=False, summary=True, trials=None, alpha=None):
    names = [f"v{i + 1}" if header else f"x{i + 1}" for i in range(len(columns))]
    exog = np.column_stack(columns)
    exog = sm.add_constant(exog, has_constant="add") if with_constant else exog
    y_arr = np.array(y, dtype=float)
    endog = y_arr if trials is None or not isinstance(trials, list) else np.column_stack([y_arr, np.array(trials, dtype=float) - y_arr])
    if isinstance(trials, (int, float)):
        endog = np.column_stack([y_arr, trials - y_arr])
    model = sm.GLM(endog, exog, family=family(name, link, alpha if alpha is not None else 1.0))
    fit = maximum(model)
    if fit is None:
        return
    y_name = "y" if header else ""
    n, width = len(y), len(columns)
    rows = [[y[r], *[c[r] for c in columns], *([trials[r]] if isinstance(trials, list) else [])] for r in range(n)]
    if header:
        rows = [[y_name, *names, *(["n"] if isinstance(trials, list) else [])], *rows]
    last = n + (1 if header else 0)
    parameter = ""
    if isinstance(trials, list):
        parameter = f"{LETTERS[width + 1]}1:{LETTERS[width + 1]}{last}"
    elif trials is not None:
        parameter = repr(trials)
    elif alpha is not None:
        parameter = repr(alpha)
    formula = f'=GLM(A1:A{last},B1:{LETTERS[width]}{last},"{name}","{link}",{flag(with_constant)},{flag(header)},{flag(summary)}{"," + parameter if parameter else ""})'
    cases.append({"formula": formula, "rows": rows, "expected": table(fit, names, with_constant, y_name, summary)})


def regressors(n, width, low=-2, high=2):
    return [[round(rng.uniform(low, high), 2) for _ in range(n)] for _ in range(width)]


def eta(columns, scale=0.5, level=0.0):
    betas = [rng.uniform(-scale, scale) for _ in columns]
    return [level + sum(b * c[r] for b, c in zip(betas, columns)) for r in range(len(columns[0]))]


def draw(name, columns, link):
    g = np.random.default_rng(rng.randint(0, 2**31))
    n = len(columns[0])
    if name == "gaussian":
        level = 5.0 if link != "inverse" else 0.5
        means = [level + e for e in eta(columns, 0.2 if link != "log" else 0.3, 0)]
        if link == "log":
            means = list(np.exp(np.array(means) / 3))
        return [round(float(m + g.normal(0, 0.3)), 3) for m in means]
    if name == "gamma":
        if link == "identity":
            means = [5 + e for e in eta(columns, 1)]
        elif link == "inverse":
            means = [1 / (0.3 + e) for e in eta(columns, 0.05)]
        else:
            means = list(np.exp(np.array(eta(columns, 0.4, 1.0))))
        return [round(float(g.gamma(4, m / 4)), 4) + 0.001 for m in means]
    if name in ("poisson", "negativebinomial"):
        means = list(np.exp(np.array(eta(columns, 0.4, 1.5)))) if link == "log" else [5 + e for e in eta(columns, 1)]
        if name == "poisson":
            return [int(g.poisson(m)) for m in means]
        return [int(g.negative_binomial(2, 2 / (2 + m))) for m in means]
    raise ValueError(name)


def probabilities(columns, link):
    if link == "log":
        return list(np.exp(np.array(eta(columns, 0.2, -1.5))))
    if link == "identity":
        return [0.5 + e for e in eta(columns, 0.08)]
    linear = np.array(eta(columns, 0.8))
    return list(1 / (1 + np.exp(-linear)))


with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    xs = [1, 3, 4, 6, 8, 9, 11, 12]
    ys = [2, 5, 4, 9, 7, 12, 10, 15]
    add("gamma", ys, [xs], "log")
    add("gamma", ys, [xs], "inverse")
    add("gaussian", ys, [xs], "identity")
    add("gaussian", ys, [xs], "log", summary=False)
    add("poisson", ys, [xs], "log")
    add("negativebinomial", ys, [xs], "log", alpha=0.5)
    add("negativebinomial", ys, [xs], "log")
    add("binomial", [1, 3, 2, 6, 5, 12, 8, 15], [xs], "logit", trials=[10, 12, 8, 15, 10, 20, 12, 18])
    add("binomial", [1, 3, 2, 6, 5, 12, 8, 15], [xs], "logit", trials=20)
    plan = [
        ("gaussian", "identity"), ("gaussian", "log"), ("gaussian", "inverse"),
        ("poisson", "log"), ("poisson", "identity"),
        ("gamma", "inverse"), ("gamma", "log"), ("gamma", "identity"),
        ("negativebinomial", "log"), ("negativebinomial", "identity"),
    ]
    for name, link in plan:
        for _ in range(3):
            width = rng.randint(1, 3)
            columns = regressors(rng.randint(width + 8, 40), width)
            y = draw(name, columns, link)
            if name in ("poisson", "negativebinomial") and sum(y) == 0:
                continue
            alpha = round(rng.uniform(0.2, 2), 2) if name == "negativebinomial" else None
            add(name, y, columns, link, with_constant=rng.random() < 0.85 or link != "log", alpha=alpha)
    for link in ["logit", "probit", "cloglog", "log", "identity"]:
        for kind in range(3):
            width = rng.randint(1, 2)
            columns = regressors(rng.randint(width + 10, 40), width)
            ps = probabilities(columns, link)
            g = np.random.default_rng(rng.randint(0, 2**31))
            if kind == 0:
                trials = [int(rng.randint(5, 30)) for _ in ps]
                add("binomial", [int(g.binomial(t, p)) for t, p in zip(trials, ps)], columns, link, trials=trials)
            elif kind == 1:
                add("binomial", [int(g.binomial(1, p)) for p in ps], columns, link)
            else:
                add("binomial", [round(float(g.beta(8 * p, 8 * (1 - p))), 3) for p in ps], columns, link)
    columns = regressors(15, 2)
    add("gamma", draw("gamma", columns, "log"), columns, "log", header=True)
    trials = [int(rng.randint(5, 30)) for _ in range(15)]
    add("binomial", [int(rng.randint(0, t)) for t in trials], columns, "logit", header=True, trials=trials)

OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases -> {OUT}")
