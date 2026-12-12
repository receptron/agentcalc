# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "statsmodels==0.15.0"]
# ///
"""Reference answers for VECTOR.AUTOREG (statsmodels' VAR), COINT.TEST and JOHANSEN.TEST.

VECTOR.AUTOREG: statsmodels' VAR(data).fit(lags or maxlags with ic, trend): the coefficient names, coefficients, standard
errors, t statistics and p values per equation, the lag order used, forecast(horizon) and irf(horizon)'s
orthogonalised responses. COINT.TEST: statsmodels.tsa.stattools.coint(y, x, trend, maxlag=, autolag=).
JOHANSEN.TEST: statsmodels.tsa.vector_ar.vecm.coint_johansen(data, det_order, k_ar_diff).

Writes tests/engine/fixtures/vector-autoreg-reference.json, which tests/engine/test_vectorAutoreg.ts compares the engine against.
Regenerate with:
    uv run tests/tools/generate_vector_autoreg_reference.py && yarn format
"""

import json
import warnings
from pathlib import Path

import numpy as np
from statsmodels.tsa.stattools import coint
from statsmodels.tsa.vector_ar.var_model import VAR
from statsmodels.tsa.vector_ar.vecm import coint_johansen

SEED = 1595

# (series, points, lags or "aic"/"bic", maxlags for the criterion or None, trend, horizon)
VAR_CASES = [
    (2, 60, 1, None, "c", 4),
    (2, 60, 2, None, "n", 3),
    (3, 80, 2, None, "c", 5),
    (3, 80, 1, None, "ct", 3),
    (2, 70, 3, None, "ctt", 2),
    (3, 90, "aic", None, "c", 4),
    (2, 120, "bic", 6, "c", 3),
    (4, 100, "aic", 4, "n", 2),
    (2, 40, 0, None, "c", 2),
]

# (regressors, points, trend, maxlag, autolag)
COINT_CASES = [
    (1, 80, "c", None, "aic"),
    (1, 80, "ct", 4, "bic"),
    (2, 100, "c", None, "aic"),
    (2, 100, "ctt", 3, None),
    (3, 120, "ct", None, "t-stat"),
    (4, 150, "c", 2, "aic"),
    (5, 200, "c", None, "aic"),
    (1, 60, "n", None, "aic"),
    (2, 90, "n", 2, None),
]

# (series, points, det_order, k_ar_diff)
JOHANSEN_CASES = [
    (2, 100, 0, 1),
    (2, 100, -1, 0),
    (3, 120, 1, 2),
    (3, 120, 0, 0),
    (4, 150, -1, 3),
    (5, 200, 1, 1),
    (12, 300, 0, 1),
]


def numbers(values):
    return [float(value) for value in np.asarray(values, dtype=float).ravel()]


def rows(matrix):
    return [numbers(row) for row in np.asarray(matrix, dtype=float)]


def cointegrated(rng, series, points):
    """Random walks sharing one stochastic trend, plus stationary noise."""
    trend = rng.standard_normal(points).cumsum()
    loads = rng.uniform(0.5, 1.5, series)
    walks = rng.standard_normal((points, series)).cumsum(axis=0) * 0.3
    return np.outer(trend, loads) + walks + rng.standard_normal((points, series))


def stable_var(rng, series, points):
    """A stationary VAR(2) with small coefficients."""
    first = rng.uniform(-0.4, 0.4, (series, series))
    second = rng.uniform(-0.2, 0.2, (series, series))
    data = np.zeros((points + 50, series))
    for t in range(2, points + 50):
        data[t] = 0.5 + first @ data[t - 1] + second @ data[t - 2] + rng.standard_normal(series)
    return data[50:]


def var_case(rng, spec):
    series, points, lags, maxlags, trend, horizon = spec
    data = stable_var(rng, series, points)
    model = VAR(data)
    fit = model.fit(maxlags=maxlags, ic=lags, trend=trend) if isinstance(lags, str) else model.fit(lags, trend=trend)
    order = fit.k_ar
    return {
        "kind": "var",
        "data": rows(data),
        "lags": lags,
        "maxlags": maxlags,
        "trend": trend,
        "horizon": horizon,
        "order": int(order),
        "names": list(fit.exog_names),
        "params": rows(fit.params),
        "bse": rows(fit.stderr),
        "tvalues": rows(fit.tvalues),
        "pvalues": rows(fit.pvalues),
        "forecast": rows(fit.forecast(data[-order:] if order else data[:0], horizon)),
        # statsmodels has no impulse responses for a VAR of no lags (it raises).
        "irf": [rows(step) for step in fit.irf(horizon).orth_irfs] if order else None,
    }


def coint_case(rng, spec):
    regressors, points, trend, maxlag, autolag = spec
    data = cointegrated(rng, regressors + 1, points)
    statistic, pvalue, critical = coint(data[:, 0], data[:, 1:], trend=trend, maxlag=maxlag, autolag=autolag)
    return {
        "kind": "coint",
        "y": numbers(data[:, 0]),
        "x": rows(data[:, 1:]),
        "trend": trend,
        "maxlag": maxlag,
        "autolag": autolag,
        "statistic": float(statistic),
        "pvalue": float(pvalue),
        "critical": [None if np.isnan(value) else float(value) for value in critical],
    }


def johansen_case(rng, spec):
    series, points, det_order, k_ar_diff = spec
    data = cointegrated(rng, series, points)
    result = coint_johansen(data, det_order, k_ar_diff)
    return {
        "kind": "johansen",
        "data": rows(data),
        "detOrder": det_order,
        "kArDiff": k_ar_diff,
        "eig": numbers(result.eig),
        "trace": numbers(result.lr1),
        "maxEigen": numbers(result.lr2),
        "traceCritical": rows(result.cvt),
        "maxEigenCritical": rows(result.cvm),
    }


def main():
    warnings.simplefilter("ignore")
    rng = np.random.default_rng(SEED)
    cases = [var_case(rng, spec) for spec in VAR_CASES]
    cases += [coint_case(rng, spec) for spec in COINT_CASES]
    cases += [johansen_case(rng, spec) for spec in JOHANSEN_CASES]
    out = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "vector-autoreg-reference.json"
    out.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")


if __name__ == "__main__":
    main()
