# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.2.6", "statsmodels==0.15.0"]
# ///
"""Reference answers for ARIMA.AUTO.

The search of R forecast's auto.arima (stepwise, Hyndman and Khandakar), run here with statsmodels: D is 1 when the
seasonal strength of STL(y, period, seasonal=11).fit(inner_iter=2, outer_iter=0) (mstl's first window and stl's
non-robust passes; 1 - var(remainder) / var(season + remainder)) exceeds 0.64, the series holds more than two periods
and is not constant (forecast's is.constant, R's all.equal tolerance); d is forecast's ndiffs over the seasonally differenced series (KPSS, level, lags
trunc(3 sqrt(n) / 13), statsmodels' kpss p-value below 0.05, at most twice). The orders are bounded as auto.arima
bounds them (a third of the points, of the seasons for P and Q, p and q below the period where P and Q may be tried),
the first start model is (1,1)(0,0) below ten points, and AIC is used for three points or fewer. As forecast's myarima,
a fit with an AR or MA root of modulus below 1.01 (the roots of statsmodels' multiplied-out polynomial_reduced_ar
and polynomial_reduced_ma, trailing coefficients of 1e-8 or less dropped; roots that cannot be taken screen it too) is never chosen: its criterion is recorded as null. Each candidate is statsmodels'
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
# forecast's myarima: a fit with an AR or MA root this close to the unit circle is never chosen.
LEAST_ROOT_MODULUS = 1.01
# The engine's pairScale bound, past which the STL input is rescaled by a power of two.
SAFE_EXPONENT = 240
# myarima drops trailing lag coefficients this small before taking the roots.
NEGLIGIBLE_COEFFICIENT = 1e-8
# R's all.equal tolerance, which forecast's is.constant uses.
CONSTANT_TOLERANCE = math.sqrt(np.finfo(float).eps)
STEPS = [(-1, 0), (0, -1), (1, 0), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)]


def kpss_pvalue(x):
    lags = int(math.trunc(3 * math.sqrt(len(x)) / 13))
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            # The engine's KPSS rescales by a power of two, which leaves the statistic unchanged but finite.
            return float(kpss(np.ldexp(x, -scale_exponent(x)), regression="c", nlags=lags)[1])
        except (ValueError, ZeroDivisionError):
            return None


def ndiffs(x):
    if is_constant(x):
        return 0
    pvalue = kpss_pvalue(x)
    if pvalue is None or math.isnan(pvalue):
        return 0
    d = 0
    while pvalue < KPSS_ALPHA and d < MAX_D:
        d += 1
        x = np.diff(x)
        if is_constant(x):
            return d
        pvalue = kpss_pvalue(x)
        if pvalue is None or math.isnan(pvalue):
            return d - 1
    return d


def scale_exponent(y):
    """The engine's pairScale: an even power of two to divide by when the largest magnitude is past 2^±240."""
    largest = np.max(np.abs(y))
    if largest == 0 or not np.isfinite(largest):
        return 0
    exponent = math.floor(math.log2(largest))
    return 0 if abs(exponent) <= SAFE_EXPONENT else exponent - int(math.fmod(exponent, 2))


def seasonal_diffs(y, period):
    if period < 2 or len(y) <= 2 * period or is_constant(y):
        return 0
    fit = STL(np.ldexp(y, -scale_exponent(y)), period=period, seasonal=11).fit(inner_iter=2, outer_iter=0)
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
        except (ValueError, IndexError, ZeroDivisionError, np.linalg.LinAlgError):
            return None, None
    value = float(getattr(tight, criterion))
    if near_unit_root(tight):
        return None, tight
    return (value if math.isfinite(value) else None), tight


def least_root(polynomial):
    coefficients = list(polynomial)
    while len(coefficients) > 1 and abs(coefficients[-1]) <= NEGLIGIBLE_COEFFICIENT:
        coefficients.pop()
    if len(coefficients) == 1:
        return math.inf
    try:
        return float(np.abs(np.polynomial.polynomial.polyroots(coefficients)).min())
    except np.linalg.LinAlgError:
        return None


def near_unit_root(fit):
    moduli = [least_root(fit.polynomial_reduced_ar), least_root(fit.polynomial_reduced_ma)]
    return any(modulus is None or modulus < LEAST_ROOT_MODULUS for modulus in moduli)


def is_constant(x):
    differing = x[x != x[0]]
    if len(differing) == 0:
        return True
    # Both means in units of the largest magnitude, so nothing overflows near the largest double.
    unit = max(np.max(np.abs(differing)), abs(x[0]))
    gap = np.mean(np.abs(differing / unit - x[0] / unit))
    scale = np.mean(np.abs(differing / unit))
    return gap / scale <= CONSTANT_TOLERANCE if scale * unit > CONSTANT_TOLERANCE else gap * unit <= CONSTANT_TOLERANCE


def bounds(n, period):
    max_sp = min(MAX_SP, n // 3 // period) if period > 1 else 0
    max_sq = min(MAX_SQ, n // 3 // period) if period > 1 else 0
    max_p = min(MAX_P, n // 3, period - 1 if max_sp > 0 else MAX_P)
    max_q = min(MAX_Q, n // 3, period - 1 if max_sq > 0 else MAX_Q)
    return max_p, max_q, max_sp, max_sq


def start_models(top, n, constant):
    max_p, max_q, max_sp, max_sq = top
    sp0, sq0, p0, q0 = (0, 0, 1, 1) if n < 10 else (1, 1, 2, 2)
    starts = [(min(p0, max_p), min(q0, max_q), min(sp0, max_sp), min(sq0, max_sq), constant), (0, 0, 0, 0, constant)]
    if max_p > 0 or max_sp > 0:
        starts.append((int(max_p > 0), 0, int(max_sp > 0), 0, constant))
    if max_q > 0 or max_sq > 0:
        starts.append((0, int(max_q > 0), 0, int(max_sq > 0), constant))
    return starts + [(0, 0, 0, 0, False)] if constant else starts


def within(orders, top, constant_allowed):
    p, q, sp, sq, c = orders
    max_p, max_q, max_sp, max_sq = top
    return 0 <= p <= max_p and 0 <= q <= max_q and 0 <= sp <= max_sp and 0 <= sq <= max_sq and (constant_allowed or not c)


def neighbours(best, top, constant_allowed):
    p, q, sp, sq, c = best
    found = [(p, q, sp + a, sq + b, c) for a, b in STEPS] + [(p + a, q + b, sp, sq, c) for a, b in STEPS] + [(p, q, sp, sq, not c)]
    return [o for o in found if within(o, top, constant_allowed)]


def search(y, period, criterion):
    sd = seasonal_diffs(y, period)
    yd = y[period:] - y[:-period] if sd else y
    d = ndiffs(yd)
    top, constant_allowed = bounds(len(y), period), d + sd <= 1
    criterion = "aic" if len(y) <= 3 else criterion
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

    for orders in start_models(top, len(y), constant_allowed):
        try_model(orders)
    while len(visits) < MAX_MODELS and best is not None and any(try_model(o) for o in neighbours(best[0], top, constant_allowed)):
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
    ("ar1", 8, 1, "aicc,aic"),
    ("noise", 6, 1, "aicc"),
    ("seasonal", 30, 2, "aicc"),
]


# A short series whose AIC and AICc choose different models, each criterion's own winner.
FIXED_CASES = [
    ("split", [10.17, 8.98, 10.49, 11.59, 10.59, 9.44, 9.28, 10.24, 10.17, 9.19, 9.68, 11.6], 1, "aicc,aic"),
]


def case(y, kind, period, criterion, horizon=4):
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


def check_scale_free():
    """The differencing tests must not depend on the size of the values, as the engine's do not."""
    lagged = np.array([1, 0, 1, 0, 1, 0, 3, 2, 3, 2, 3, 2], dtype=float)
    windowed = np.array([-4, 4, 5, 5, 4, -3, -1, -4, 1, -2, -5, 1], dtype=float)
    for size in (1.0, 1e175):
        assert ndiffs(lagged * size) == 1, size
        assert seasonal_diffs(windowed * size, 2) == 0, size


def main():
    check_scale_free()
    rng = np.random.default_rng(SEED)
    cases = []
    for kind, n, period, criteria in CASES:
        y = series(rng, kind, n, period)
        cases += [case(y, kind, period, criterion) for criterion in criteria.split(",")]
    for kind, values, period, criteria in FIXED_CASES:
        cases += [case(np.array(values), kind, period, criterion) for criterion in criteria.split(",")]
    OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
