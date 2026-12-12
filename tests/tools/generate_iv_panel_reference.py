# /// script
# requires-python = ">=3.11"
# dependencies = ["linearmodels==7.1", "numpy==2.5.2", "pandas==3.0.5", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for IV2SLS and PANELOLS, from linearmodels.

Writes tests/engine/fixtures/iv-panel-reference.json, which tests/engine/test_ivPanel.ts compares the
engine against. IV2SLS is `IV2SLS(y, exog, endog, instruments).fit(cov_type=...)` at linearmodels'
defaults (debiased=False): params, std_errors, tstats (z), pvalues, conf_int(), R², adjusted R², the
Wald statistic `f_statistic` and its p, nobs, df_resid and df_model. PANELOLS is
`PanelOLS(y, X, entity_effects=..., time_effects=...).fit(cov_type=...)` at its defaults
(debiased=True, auto_df): the same coefficient table (t), R², `f_statistic_robust` and its p, nobs, the
entity and period counts and df_resid. statsmodels OLS on the demeaned data cross-checks every one-way
panel's point estimates.
One deliberate departure: a cluster covariance has rank at most G - 1, so when the Wald statistic
would test more coefficients than that the engine answers it and its p as #NUM!, and so does this
fixture.
Regenerate with:  uv run tests/tools/generate_iv_panel_reference.py
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
import statsmodels.api as sm
from linearmodels.iv import IV2SLS
from linearmodels.panel import PanelOLS

SEED = 1658
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "iv-panel-reference.json"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
Z_HEADER = ["coef", "std err", "z", "P>|z|", "[0.025", "0.975]"]
T_HEADER = ["coef", "std err", "t", "P>|t|", "[0.025", "0.975]"]
BLANK = [""] * (len(Z_HEADER) - 1)

rng = random.Random(SEED)
np_rng = np.random.default_rng(SEED)
cases = []


def coefficient_rows(fit, names):
    interval = fit.conf_int().values
    values = zip(fit.params.values, fit.std_errors.values, fit.tstats.values, fit.pvalues.values, interval[:, 0], interval[:, 1])
    return [[name, *[float(v) for v in row]] for name, row in zip(names, values)]


def labelled(rows):
    return [[label, value if isinstance(value, str) else float(value), *BLANK] for label, value in rows]


def column_range(start, count, rows):
    if count == 0:
        return ""
    return f"{LETTERS[start]}1:{LETTERS[start + count - 1]}{rows}"


def add_iv(y, exog, endog, instruments, cov="unadjusted", groups=None, with_constant=True, header=False):
    n = len(y)
    ex = np.column_stack([np.ones(n), *exog]) if with_constant else (np.column_stack(exog) if exog else None)
    kwargs = {"clusters": pd.Series(groups)} if cov == "clustered" else {}
    fit = IV2SLS(np.array(y), ex, np.column_stack(endog), np.column_stack(instruments)).fit(cov_type=cov, **kwargs)
    names = (["const"] if with_constant else []) + [f"{'v' if header else 'x'}{i + 1}" for i in range(len(exog))]
    names += [f"{'w' if header else 'endog'}{i + 1}" for i in range(len(endog))]
    tested = len(fit.params) - (1 if with_constant else 0)
    untestable = cov == "clustered" and tested > len(set(groups)) - 1
    wald = ("#NUM!", "#NUM!") if untestable else (fit.f_statistic.stat, fit.f_statistic.pval)
    y_name = "q" if header else ""
    table = [[y_name, *Z_HEADER], *coefficient_rows(fit, names)] + labelled(
        [
            ("R-squared", fit.rsquared),
            ("Adj. R-squared", fit.rsquared_adj),
            ("Wald chi2", wald[0]),
            ("Prob (Wald chi2)", wald[1]),
            ("No. Observations", fit.nobs),
            ("Df Residuals", fit.df_resid),
            ("Df Model", fit.df_model),
        ]
    )
    rows = n + (1 if header else 0)
    widths = [len(exog), len(endog), len(instruments)]
    start = 1
    ranges = []
    for width in widths:
        ranges.append(column_range(start, width, rows))
        start += width
    group_range = f"{LETTERS[start]}1:{LETTERS[start]}{rows}"
    args = [f"A1:A{rows}", *ranges, "TRUE" if with_constant else "FALSE", "TRUE" if header else "FALSE"]
    args += [f'"{cov}"'] + ([group_range] if cov == "clustered" else [])
    sheet = [[y[r], *[c[r] for c in exog + endog + instruments], groups[r] if groups is not None else 0] for r in range(n)]
    if header:
        sheet.insert(0, [y_name, *[f"v{i + 1}" for i in range(len(exog))], *[f"w{i + 1}" for i in range(len(endog))], *[f"z{i + 1}" for i in range(len(instruments))], "g"])
    cases.append({"formula": f"=IV2SLS({','.join(args)})", "rows": sheet, "expected": table})


def check_with_statsmodels(y, xs, entities, fit):
    frame = pd.DataFrame({"y": y, **{f"x{i}": x for i, x in enumerate(xs)}, "e": entities})
    demeaned = frame.groupby("e").transform(lambda s: s - s.mean())
    ols = sm.OLS(demeaned["y"].values, demeaned[[f"x{i}" for i in range(len(xs))]].values).fit()
    assert np.allclose(ols.params, fit.params.values, rtol=1e-10, atol=1e-12)


def add_panel(y, xs, entities, times, entity_effects=True, time_effects=False, cov="unadjusted", groups=None, header=False, give_time=True):
    index = pd.MultiIndex.from_arrays([entities, times])
    frame = pd.DataFrame({f"x{i + 1}": x for i, x in enumerate(xs)}, index=index)
    if cov == "clustered":
        kwargs = {"cluster_entity": True} if groups is None else {"clusters": pd.DataFrame({"g": groups}, index=index)}
    else:
        kwargs = {}
    fit = PanelOLS(pd.Series(y, index=index), frame, entity_effects=entity_effects, time_effects=time_effects).fit(cov_type=cov, **kwargs)
    if entity_effects and not time_effects:
        check_with_statsmodels(y, xs, entities, fit)
    names = [f"{'v' if header else 'x'}{i + 1}" for i in range(len(xs))]
    cluster_count = len(set(entities if groups is None else groups))
    untestable = cov == "clustered" and len(xs) > cluster_count - 1
    f = ("#NUM!", "#NUM!") if untestable else (fit.f_statistic_robust.stat, fit.f_statistic_robust.pval)
    y_name = "sales" if header else ""
    table = [[y_name, *T_HEADER], *coefficient_rows(fit, names)] + labelled(
        [
            ("R-squared", fit.rsquared),
            ("F-statistic", f[0]),
            ("Prob (F-statistic)", f[1]),
            ("No. Observations", fit.nobs),
            ("Entities", len(set(entities))),
            ("Time periods", len(set(times)) if give_time else "#N/A"),
            ("Df Residuals", fit.df_resid),
        ]
    )
    n = len(y)
    rows = n + (1 if header else 0)
    width = len(xs)
    e, t, g = LETTERS[width + 1], LETTERS[width + 2], LETTERS[width + 3]
    args = [f"A1:A{rows}", f"B1:{LETTERS[width]}{rows}", f"{e}1:{e}{rows}", f"{t}1:{t}{rows}" if give_time else ""]
    args += ["TRUE" if entity_effects else "FALSE", "TRUE" if time_effects else "FALSE", "TRUE" if header else "FALSE", f'"{cov}"']
    if groups is not None:
        args.append(f"{g}1:{g}{rows}")
    sheet = [[y[r], *[x[r] for x in xs], entities[r], times[r], groups[r] if groups is not None else 0] for r in range(n)]
    if header:
        sheet.insert(0, [y_name, *names, "store", "month", "g"])
    cases.append({"formula": f"=PANELOLS({','.join(args)})", "rows": sheet, "expected": table})


def numbers(n, scale=1.0):
    return [round(v, 3) for v in np_rng.normal(scale=scale, size=n)]


def iv_data(n, n_exog, n_endog, n_instruments):
    instruments = [numbers(n) for _ in range(n_instruments)]
    exog = [numbers(n, 2) for _ in range(n_exog)]
    shock = np_rng.normal(size=n)
    endog = []
    for _ in range(n_endog):
        loading = np_rng.uniform(0.4, 1.5, size=n_instruments)
        endog.append([round(float(v), 3) for v in np.column_stack(instruments) @ loading + 0.6 * shock + np_rng.normal(size=n)])
    beta = np_rng.uniform(-2, 2, size=n_exog + n_endog)
    regressors = np.column_stack(exog + endog)
    y = [round(float(v), 3) for v in 1.5 + regressors @ beta + shock]
    return y, exog, endog, instruments


def panel_data(n_entities, n_times, n_x, drop_share=0.0):
    cells = [(e, t) for e in range(n_entities) for t in range(n_times) if rng.random() >= drop_share]
    entities = [f"s{e}" for e, _ in cells]
    times = [2020 + t for _, t in cells]
    entity_level = {e: np_rng.normal(scale=3) for e in range(n_entities)}
    time_level = {t: np_rng.normal() for t in range(n_times)}
    xs = [[round(float(np_rng.normal() + 0.4 * entity_level[e]), 3) for e, _ in cells] for _ in range(n_x)]
    beta = np_rng.uniform(-2, 2, size=n_x)
    y = [round(float(sum(b * x[i] for b, x in zip(beta, xs)) + entity_level[e] + time_level[t] + np_rng.normal()), 3) for i, (e, t) in enumerate(cells)]
    return y, xs, entities, times


def groups_for(n, count):
    labels = [rng.randrange(count) for _ in range(n)]
    labels[:count] = range(count)
    return [f"g{label}" for label in labels]


with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    for cov in ["unadjusted", "robust", "clustered"]:
        for _ in range(4):
            n = rng.randint(20, 60)
            n_endog = rng.randint(1, 2)
            data = iv_data(n, rng.randint(0, 2), n_endog, n_endog + rng.randint(0, 2))
            groups = groups_for(n, rng.randint(5, 9)) if cov == "clustered" else None
            add_iv(*data, cov=cov, groups=groups, with_constant=rng.random() < 0.8)
    add_iv(*iv_data(30, 1, 1, 2), header=True)
    for cov in ["unadjusted", "robust", "clustered"]:
        for entity_effects, time_effects in [(True, False), (False, True), (True, True), (False, False)]:
            drop = rng.choice([0.0, 0.2])
            y, xs, entities, times = panel_data(rng.randint(5, 9), rng.randint(4, 7), rng.randint(1, 3), drop)
            add_panel(y, xs, entities, times, entity_effects, time_effects, cov)
    y, xs, entities, times = panel_data(8, 5, 2, 0.1)
    add_panel(y, xs, entities, times, True, False, "clustered", groups=groups_for(len(y), 6))
    y, xs, entities, times = panel_data(6, 5, 2, 0.0)
    add_panel(y, xs, entities, times, True, False, "unadjusted", header=True)
    y, xs, entities, times = panel_data(7, 4, 1, 0.0)
    add_panel(y, xs, entities, times, True, False, "robust", give_time=False)
    add_iv(*iv_data(30, 2, 1, 2), cov="clustered", groups=groups_for(30, 3))
    y, xs, entities, times = panel_data(6, 5, 3, 0.0)
    add_panel(y, xs, entities, times, True, False, "clustered", groups=groups_for(len(y), 3))

OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases -> {OUT}")
