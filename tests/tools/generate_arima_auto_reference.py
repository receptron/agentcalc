# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.2.6", "statsmodels==0.15.0"]
# ///
"""Reference answers for ARIMA.AUTO.

The search of R forecast's auto.arima (stepwise, Hyndman and Khandakar), run here with statsmodels: D is 1 when the
seasonal strength of STL(y, period).fit() (1 - var(remainder) / var(season + remainder)) exceeds 0.64 and the series
holds two periods; d is pmdarima's ndiffs over the seasonally differenced series (KPSS, level, lags
trunc(3 sqrt(n) / 13), statsmodels' kpss p-value below 0.05, at most twice). Each candidate is statsmodels'
ARIMA(y, order, seasonal_order, trend).fit(), refitted from its optimum to a tight tolerance (the optimum the engine's
ARIMA is pinned to), with a constant as trend "c" without differencing and "t" (a drift) with one difference. The
criterion of each model visited is recorded in order, with the chosen model's forecast.

Writes tests/engine/fixtures/arima-auto-reference.json, which tests/engine/test_arimaAutoReference.ts compares the
engine against. Regenerate with:
    uv run tests/tools/generate_arima_auto_reference.py && yarn format
"""

import json
import math
import warnings
from pathlib import Path

import numpy as np
from statsmodels.tsa.arima.model import ARIMA
from statsmodels.tsa.seasonal import STL
from statsmodels.tsa.stattools import kpss

SEED = 398
TIGHT = {"maxiter": 5000, "pgtol": 1e-12, "factr": 10.0}
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "arima-auto-reference.json"
MAX_P, MAX_Q, MAX_SP, MAX_SQ, MAX_MODELS, MAX_D = 5, 5, 2, 2, 94, 2
STRENGTH_LIMIT, KPSS_ALPHA = 0.64, 0.05
STEPS = [(-1, 0), (0, -1), (1, 0), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)]


def kpss_pvalue(x):
    lags = int(math.trunc(3 * math.sqrt(len(x)) / 13))
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            return float(kpss(x, regression="c", nlags=lags)[1])
        except (ValueError, ZeroDivisionError):
            return None


def ndiffs(x):
    if np.all(x == x[0]):
        return 0
    pvalue = kpss_pvalue(x)
    if pvalue is None or math.isnan(pvalue):
        return 0
    d = 0
    while pvalue < KPSS_ALPHA and d < MAX_D:
        d += 1
        x = np.diff(x)
        if np.all(x == x[0]):
            return d
        pvalue = kpss_pvalue(x)
        if pvalue is None or math.isnan(pvalue):
            return d - 1
    return d


def seasonal_diffs(y, period):
    if period < 2 or len(y) < 2 * period:
        return 0
    fit = STL(y, period=period).fit()
    remainder, season = np.asarray(fit.resid), np.asarray(fit.seasonal)
    total = np.var(season + remainder, ddof=1)
    strength = 0.0 if total == 0 else max(0.0, min(1.0, 1 - np.var(remainder, ddof=1) / total))
    return 1 if strength > STRENGTH_LIMIT else 0


def fit_model(y, orders, d, sd, period, criterion):
    p, q, sp, sq, constant = orders
    trend = ("c" if d + sd == 0 else "t") if constant else "n"
    seasonal = (sp, sd, sq, period) if period > 1 else (0, 0, 0, 0)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            model = ARIMA(y, order=(p, d, q), seasonal_order=seasonal, trend=trend)
            first = model.fit()
            tight = model.fit(start_params=first.params, method_kwargs=dict(TIGHT))
        except (ValueError, np.linalg.LinAlgError):
            return None, None
    value = float(getattr(tight, criterion))
    return (value if math.isfinite(value) else None), tight


def start_models(seasonal, constant):
    s = 1 if seasonal else 0
    starts = [(2, 2, s, s, constant), (0, 0, 0, 0, constant), (1, 0, s, 0, constant), (0, 1, 0, s, constant)]
    return starts + [(0, 0, 0, 0, False)] if constant else starts


def within(orders, seasonal, constant_allowed):
    p, q, sp, sq, c = orders
    top_sp, top_sq = (MAX_SP, MAX_SQ) if seasonal else (0, 0)
    return 0 <= p <= MAX_P and 0 <= q <= MAX_Q and 0 <= sp <= top_sp and 0 <= sq <= top_sq and (constant_allowed or not c)


def neighbours(best, seasonal, constant_allowed):
    p, q, sp, sq, c = best
    found = [(p, q, sp + a, sq + b, c) for a, b in STEPS] + [(p + a, q + b, sp, sq, c) for a, b in STEPS] + [(p, q, sp, sq, not c)]
    return [o for o in found if within(o, seasonal, constant_allowed)]


def search(y, period, criterion):
    sd = seasonal_diffs(y, period)
    yd = y[period:] - y[:-period] if sd else y
    d = ndiffs(yd)
    seasonal, constant_allowed = period > 1, d + sd <= 1
    visits, fits, best = [], {}, None

    def try_model(orders):
        nonlocal best
        if len(visits) >= MAX_MODELS or any(v["orders"] == list(orders) for v in visits):
            return False
        value, fit = fit_model(y, orders, d, sd, period, criterion)
        visits.append({"orders": list(orders), "criterion": value})
        fits[orders] = fit
        if value is None or (best is not None and best[1] is not None and value >= best[1]):
            return False
        best = (orders, value)
        return True

    for orders in start_models(seasonal, constant_allowed):
        try_model(orders)
    while len(visits) < MAX_MODELS and best is not None and any(try_model(o) for o in neighbours(best[0], seasonal, constant_allowed)):
        pass
    return d, sd, visits, best, fits


def series(rng, kind, n, period):
    e = rng.standard_normal(n + 50)
    if kind == "ar1":
        y = np.zeros(n + 50)
        for t in range(1, n + 50):
            y[t] = 0.6 * y[t - 1] + e[t]
        return y[50:] + 10
    if kind == "drift":
        return np.cumsum(0.3 + e[50:]) + 5
    if kind == "arma":
        y = np.zeros(n + 50)
        for t in range(1, n + 50):
            y[t] = 0.5 * y[t - 1] + e[t] + 0.4 * e[t - 1]
        return y[50:]
    if kind == "seasonal":
        t = np.arange(n)
        return 20 + 0.1 * t + 5 * np.sin(2 * np.pi * t / period) + e[50:]
    if kind == "twice":
        return np.cumsum(np.cumsum(0.2 * e[50:])) + 50
    return e[50:] + 3


CASES = [
    ("ar1", 80, 1, "aicc"),
    ("drift", 90, 1, "aicc"),
    ("arma", 100, 1, "aic"),
    ("noise", 60, 1, "bic"),
    ("twice", 70, 1, "aicc"),
    ("seasonal", 48, 4, "aicc"),
    ("seasonal", 72, 12, "aicc"),
]


def case(rng, kind, n, period, criterion, horizon=4):
    y = series(rng, kind, n, period)
    d, sd, visits, best, fits = search(y, period, criterion)
    forecast = None
    if best is not None:
        prediction = fits[best[0]].get_forecast(horizon)
        forecast = {"mean": prediction.predicted_mean.tolist(), "se": prediction.se_mean.tolist()}
    return {
        "kind": kind,
        "values": y.tolist(),
        "period": period,
        "criterion": criterion,
        "horizon": horizon,
        "d": d,
        "seasonalD": sd,
        "visits": visits,
        "best": None if best is None else list(best[0]),
        "forecast": forecast,
    }


def main():
    rng = np.random.default_rng(SEED)
    cases = [case(rng, *spec) for spec in CASES]
    OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
