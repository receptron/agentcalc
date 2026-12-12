# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "statsmodels==0.15.0"]
# ///
"""Reference answers for ARIMA, ARIMA.FILTER and STATESPACE.LEVEL.

ARIMA: statsmodels' ARIMA(y, exog, order, seasonal_order, trend).fit(), its default exact likelihood by the
state-space form, with the starting parameters, the fitted parameters, their "opg" standard errors, the
log-likelihood and information criteria, the residuals, and get_forecast's mean and standard error. Missing
points are NaN (null in the JSON). STATESPACE.LEVEL: UnobservedComponents(y, "local level" or "local linear
trend").fit(), with the smoothed state and the forecasts. Each is also refitted from its optimum to a tight
tolerance ("tight"), the optimum the engine's log-likelihood is pinned to.

Writes tests/engine/fixtures/arima-reference.json, which tests/engine/test_arima.ts compares the engine
against. Regenerate with:
    uv run tests/tools/generate_arima_reference.py && yarn format
"""

import json
import warnings
from pathlib import Path

import numpy as np
from statsmodels.tsa.arima.model import ARIMA
from statsmodels.tsa.statespace.structural import UnobservedComponents

SEED = 1588
# A second fit from the default one's optimum, run until L-BFGS-B's projected gradient is negligible, so the
# log-likelihood is pinned at the optimum rather than where the default 50 iterations stop.
TIGHT = {"maxiter": 5000, "pgtol": 1e-12, "factr": 10.0}
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "arima-reference.json"

# (order, seasonal_order, trend, points, exog columns, missing points, horizon)
ARIMA_CASES = [
    ((1, 0, 0), (0, 0, 0, 0), "c", 80, 0, 0, 3),
    ((1, 0, 1), (0, 0, 0, 0), "c", 100, 0, 0, 4),
    ((1, 1, 1), (0, 0, 0, 0), "n", 100, 0, 0, 5),
    ((0, 1, 1), (0, 0, 0, 0), "n", 60, 0, 0, 3),
    ((2, 0, 0), (0, 0, 0, 0), "n", 90, 0, 0, 2),
    ((0, 0, 2), (0, 0, 0, 0), "c", 70, 0, 0, 3),
    ((1, 1, 0), (0, 0, 0, 0), "t", 80, 0, 0, 4),
    ((1, 0, 0), (0, 0, 0, 0), "c", 90, 2, 0, 3),
    ((1, 0, 1), (0, 0, 0, 0), "c", 100, 0, 6, 3),
    ((0, 1, 1), (0, 1, 1, 12), "n", 108, 0, 0, 12),
    ((1, 0, 0), (1, 0, 0, 4), "c", 80, 0, 0, 8),
    ((2, 1, 0), (1, 0, 0, 4), "t", 96, 1, 0, 4),
    ((0, 2, 1), (0, 0, 0, 0), "n", 70, 0, 0, 3),
    ((0, 0, 0), (0, 0, 0, 0), "c", 50, 0, 0, 2),
    ((1, 0, 0), (0, 1, 0, 4), "n", 64, 0, 0, 4),
    ((1, 0, 0), (0, 0, 0, 0), "ct", 80, 0, 0, 3),
    ((1, 1, 1), (0, 0, 0, 0), "n", 90, 1, 5, 3),
    ((2, 0, 2), (0, 0, 0, 0), "c", 150, 0, 0, 3),
    ((0, 1, 0), (0, 0, 1, 4), "n", 72, 0, 0, 4),
    ((1, 0, 0), (0, 0, 0, 0), "n", 40, 0, 0, 2),
]

# Short series whose starting parameters take statsmodels' too-few-points path: (order, seasonal, trend, points).
START_CASES = [
    ((0, 0, 2), (0, 0, 0, 0), "n", 6),
    ((2, 0, 1), (0, 0, 0, 0), "c", 3),
    ((1, 0, 0), (0, 0, 1, 4), "n", 10),
    ((0, 0, 0), (0, 0, 0, 0), "n", 5),
    ((0, 0, 0), (0, 0, 0, 0), "c", 5),
    ((1, 1, 0), (0, 0, 0, 0), "n", 4),
]


def arma_series(rng, points, ar, ma, seasonal_ar, period):
    shocks = rng.standard_normal(points + 50)
    out = np.zeros(points + 50)
    for t in range(points + 50):
        value = shocks[t]
        value += sum(a * out[t - i - 1] for i, a in enumerate(ar) if t - i - 1 >= 0)
        value += sum(m * shocks[t - i - 1] for i, m in enumerate(ma) if t - i - 1 >= 0)
        if period and t - period >= 0:
            value += seasonal_ar * out[t - period]
        out[t] = value
    return out[50:]


def integrated(series, d, seasonal_d, period):
    out = series.copy()
    for _ in range(seasonal_d):
        for t in range(period, len(out)):
            out[t] += out[t - period]
    for _ in range(d):
        out = np.cumsum(out)
    return out


def nulled(values):
    return [None if np.isnan(v) else float(v) for v in np.asarray(values, dtype=float)]


def arima_case(rng, spec):
    order, seasonal, trend, points, exog_columns, missing, horizon = spec
    ar = rng.uniform(-0.7, 0.7, order[0]).tolist()
    ma = rng.uniform(-0.6, 0.6, order[2]).tolist()
    base = arma_series(rng, points + horizon, ar, ma, 0.4 if seasonal[0] else 0.0, seasonal[3])
    exog_all = rng.standard_normal((points + horizon, exog_columns)) if exog_columns else None
    y_all = integrated(base, order[1], seasonal[1], seasonal[3]) + 3.0
    if exog_all is not None:
        y_all = y_all + exog_all @ rng.uniform(-2, 2, exog_columns)
    if trend in ("t", "ct"):
        y_all = y_all + 0.05 * np.arange(1, points + horizon + 1)
    y = y_all[:points].copy()
    if missing:
        y[rng.choice(np.arange(5, points - 5), missing, replace=False)] = np.nan
    exog = None if exog_all is None else exog_all[:points]
    future = None if exog_all is None else exog_all[points:]
    model = ARIMA(y, exog=exog, order=order, seasonal_order=seasonal, trend=trend)
    fit = model.fit()
    tight = model.fit(start_params=fit.params, method_kwargs=dict(TIGHT))
    forecast = fit.get_forecast(horizon, exog=future)
    return {
        "kind": "arima",
        "y": nulled(y),
        "exog": None if exog is None else exog.tolist(),
        "futureExog": None if future is None else future.tolist(),
        "order": list(order),
        "seasonalOrder": list(seasonal),
        "trend": trend,
        "horizon": horizon,
        "names": list(model.param_names),
        "start": model.start_params.tolist(),
        "params": fit.params.tolist(),
        "bse": fit.bse.tolist(),
        "llf": float(fit.llf),
        "aic": float(fit.aic),
        "bic": float(fit.bic),
        "hqic": float(fit.hqic),
        "converged": bool(fit.mle_retvals["converged"]),
        "tightParams": tight.params.tolist(),
        "tightLlf": float(tight.llf),
        "resid": nulled(fit.resid),
        "forecast": forecast.predicted_mean.tolist(),
        "forecastSe": forecast.se_mean.tolist(),
    }


def start_case(rng, spec):
    order, seasonal, trend, points = spec
    y = rng.standard_normal(points).cumsum() + 2.0
    model = ARIMA(y, order=order, seasonal_order=seasonal, trend=trend)
    return {"kind": "start", "y": nulled(y), "order": list(order), "seasonalOrder": list(seasonal), "trend": trend, "start": model.start_params.tolist()}


def level_case(rng, trend, points, missing, horizon):
    level = np.cumsum(rng.normal(0, 0.5, points))
    if trend:
        level = level + np.cumsum(np.cumsum(rng.normal(0, 0.05, points)))
    y = level + rng.normal(0, 0.8, points) + 10
    if missing:
        y[rng.choice(np.arange(3, points - 3), missing, replace=False)] = np.nan
    model = UnobservedComponents(y, "local linear trend" if trend else "local level")
    fit = model.fit(disp=0)
    tight = model.fit(start_params=fit.params, disp=0, **TIGHT)
    forecast = fit.get_forecast(horizon)
    return {
        "kind": "level",
        "y": nulled(y),
        "trend": trend,
        "horizon": horizon,
        "names": list(model.param_names),
        "params": fit.params.tolist(),
        "bse": fit.bse.tolist(),
        "llf": float(fit.llf),
        "aic": float(fit.aic),
        "bic": float(fit.bic),
        "converged": bool(fit.mle_retvals["converged"]),
        "tightParams": tight.params.tolist(),
        "tightLlf": float(tight.llf),
        "smoothed": fit.smoothed_state.tolist(),
        "forecast": forecast.predicted_mean.tolist(),
        "forecastSe": forecast.se_mean.tolist(),
    }


def main():
    warnings.simplefilter("ignore")
    rng = np.random.default_rng(SEED)
    cases = [arima_case(rng, spec) for spec in ARIMA_CASES]
    cases += [start_case(rng, spec) for spec in START_CASES]
    for trend in (False, True):
        for points, missing in ((60, 0), (80, 4), (120, 0)):
            cases.append(level_case(rng, trend, points, missing, 4))
    OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")


if __name__ == "__main__":
    main()
