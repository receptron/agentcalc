# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for ETS, HOLTWINTERS and THETA.

ETS: statsmodels' ETSModel(y, error, trend, damped_trend, seasonal, seasonal_periods).fit(), with the internal
start (beta and gamma as statsmodels searches them, beta/alpha and gamma/(1 - alpha)), the fitted internal
parameters, the log-likelihood and criteria, the fitted values, and get_prediction(...).summary_frame() over the
horizon with the simulation drawn from np.random.RandomState(seed). HOLTWINTERS: holtwinters.ExponentialSmoothing
(y, trend, damped_trend, seasonal, seasonal_periods).fit(), with its parameters, SSE, criteria and forecasts.
THETA: ThetaModel(y, period, deseasonalize).fit(), with b0, alpha, sigma2, the forecasts and prediction_intervals.
And np.random.RandomState(seed).standard_normal's first draws for a few seeds.

statsmodels' searches stop short of the optimum on these objectives, so each fit is also refined ("tight"): ETS and
Holt-Winters by L-BFGS-B from statsmodels' own optimum to a tight tolerance, Theta's alpha by a bounded scalar
search and its sigma2 by a tight SARIMAX refit. The engine's objective is pinned to be no worse than statsmodels'
answer, and its parameters to the tight optimum where it reaches the same one.

Writes tests/engine/fixtures/exponential-smoothing-reference.json, which tests/engine/test_exponentialSmoothing.ts
compares the engine against. Regenerate with:
    uv run tests/tools/generate_exponential_smoothing_reference.py && yarn format
"""

import json
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.optimize import minimize, minimize_scalar
from statsmodels.tsa.exponential_smoothing.ets import ETSModel
from statsmodels.tsa.forecasting.theta import ThetaModel
from statsmodels.tsa.holtwinters import ExponentialSmoothing
from statsmodels.tsa.statespace.sarimax import SARIMAX

SEED = 1659
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "exponential-smoothing-reference.json"
TIGHT = {"maxiter": 20000, "maxfun": 200000, "ftol": 1e-15, "gtol": 1e-10}
SES_BOUNDS = (1e-4, 1 - 1e-4)
# numpy's legacy normal draws for these seeds, which the simulated bounds are built on.
NORMAL_SEEDS = [0, 1, 1659, 2**32 - 1]
NORMAL_DRAWS = 9
LETTER = {"N": None, "A": "add", "M": "mul"}

# Every model code, with (period, points, horizon, simulation seed) cycling through these; 13 points with period 4
# falls below 10 + 2·(4//2), so those cases start from the simple initial states.
MODEL_CODES = [error + trend + seasonal for error in "AM" for trend in ("N", "A", "Ad", "M", "Md") for seasonal in "NAM"]
SETTINGS = [(4, 13, 3, 0), (12, 36, 4, 1), (4, 40, 5, 2), (7, 50, 6, 3)]
ETS_CASES = [(code, *SETTINGS[index % len(SETTINGS)]) for index, code in enumerate(MODEL_CODES)]
# (trend, damped, seasonal, period, points, horizon)
HW_CASES = [
    ("N", False, "N", 1, 40, 3),
    ("A", False, "N", 1, 40, 4),
    ("A", True, "N", 1, 50, 5),
    ("M", False, "N", 1, 8, 3),
    ("M", True, "N", 1, 45, 3),
    ("N", False, "A", 4, 32, 4),
    ("N", False, "M", 4, 12, 6),
    ("A", False, "A", 4, 36, 5),
    ("A", False, "M", 12, 60, 12),
    ("A", True, "M", 12, 72, 6),
    ("A", True, "A", 4, 40, 4),
    ("M", False, "M", 4, 40, 4),
    ("M", True, "M", 4, 44, 3),
]
# (period or None, points, horizon, theta, positive series)
THETA_CASES = [
    (None, 40, 4, 2.0, True),
    (4, 48, 6, 2.0, True),
    (12, 96, 12, 2.0, True),
    (4, 40, 5, 3.0, False),
    (4, 30, 3, 1.0, True),
    (7, 70, 7, 2.5, True),
]


def series(rng, points, period, positive=True):
    t = np.arange(points)
    trend = 50 + rng.uniform(-0.3, 0.6) * t
    season = 1 + rng.uniform(0.05, 0.3) * np.sin(2 * np.pi * t / max(period, 2) + rng.uniform(0, 6))
    noise = np.exp(rng.normal(0, rng.uniform(0.01, 0.06), points))
    values = trend * season * noise
    return [float(v) for v in (values if positive else values - 55)]


def ets_model(code, period, y):
    error, seasonal = LETTER[code[0]], LETTER[code[-1]]
    trend = LETTER[code[1]]
    # A Series, not an array: get_prediction reads the predicted mean's index.
    return ETSModel(pd.Series(y), error=error, trend=trend, damped_trend="d" in code, seasonal=seasonal,
                    seasonal_periods=period if seasonal else None)


def star(internal):
    """statsmodels' internal parameters with beta and gamma as its search sees them."""
    values = [float(v) for v in internal]
    alpha = values[0]
    values[1] = values[1] / alpha
    values[2] = values[2] / (1 - alpha)
    return values


def finite(value):
    """A number, or None (null) where statsmodels answers NaN: a simulated path can leave the real numbers."""
    return float(value) if np.isfinite(value) else None


def frame(res, points, horizon, seed):
    prediction = res.get_prediction(start=points, end=points + horizon - 1, rng=np.random.RandomState(seed))
    table = prediction.summary_frame()
    return [[finite(row["mean"]), finite(row["pi_lower"]), finite(row["pi_upper"])] for _, row in table.iterrows()]


def ets_refined(mod, res):
    """L-BFGS-B over statsmodels' internal search space from its own optimum, to a tight tolerance."""
    start = np.array(star(mod._internal_params(np.asarray(res.params))))
    bounds = mod._setup_bounds()
    free = [i for i, (low, high) in enumerate(bounds) if low != high]

    def negative(x):
        full = start.copy()
        full[free] = x
        yhat, xhat = np.zeros(mod.nobs), np.zeros((mod.nobs, mod._k_states_internal))
        value = -mod._loglike_internal(full, yhat, xhat, np.zeros(len(full), dtype=np.int64), np.zeros(len(full)), True, True)
        return value if np.isfinite(value) else 1e300

    box = [tuple(None if not np.isfinite(b) else b for b in bounds[i]) for i in free]
    refined = minimize(negative, start[free], method="L-BFGS-B", bounds=box, options=TIGHT)
    full = start.copy()
    full[free] = refined.x
    return full


def from_star(internal):
    values = list(internal)
    values[1] = values[1] * values[0]
    values[2] = values[2] * (1 - values[0])
    return values


def ets_case(rng, code, period, points, horizon, seed):
    y = series(rng, points, period)
    mod = ets_model(code, period, y)
    start = star(mod._convert_and_bound_start_params(mod.start_params))
    res = mod.fit(disp=False)
    tight = ets_refined(mod, res)
    tight_res = mod.smooth(mod._model_params(np.array(from_star(tight))))
    return {
        "kind": "ets", "y": y, "model": code, "period": period, "horizon": horizon, "seed": seed,
        "names": list(mod.param_names), "start": start, "params": [float(v) for v in res.params],
        "internal": star(mod._internal_params(np.asarray(res.params))), "llf": float(res.llf),
        "criteria": [float(res.llf), float(res.aic), float(res.aicc), float(res.bic)],
        "fitted": [float(v) for v in res.fittedvalues], "forecast": frame(res, points, horizon, seed),
        "tightInternal": [float(v) for v in tight], "tightLlf": float(tight_res.llf),
        "tightForecast": frame(tight_res, points, horizon, seed),
    }


def hw_model(trend, damped, seasonal, period, y):
    return ExponentialSmoothing(np.array(y), trend=LETTER[trend], damped_trend=damped, seasonal=LETTER[seasonal],
                                seasonal_periods=period if seasonal != "N" else None)


def hw_params(res):
    """[alpha, beta, gamma, l0, b0, phi, seasons...], a part the model lacks as 0 (phi as 1)."""
    p = res.params
    present = [p[name] for name in ("smoothing_level", "smoothing_trend", "smoothing_seasonal", "initial_level", "initial_trend")]
    values = [float(v) if v is not None and np.isfinite(v) else 0.0 for v in present]
    return values + [float(p["damping_trend"]) if np.isfinite(p["damping_trend"]) else 1.0] + [float(v) for v in p["initial_seasons"]]


def hw_case(rng, trend, damped, seasonal, period, points, horizon):
    y = series(rng, points, period)
    mod = hw_model(trend, damped, seasonal, period, y)
    res = mod.fit()
    free = np.asarray(res.params_formatted["optimized"], dtype=bool)
    tight = mod.fit(start_params=np.asarray(res.params_formatted["param"])[free], use_brute=False,
                    minimize_kwargs={"options": TIGHT})
    code = f"{trend}{'d' if damped else ''}{seasonal}"
    return {
        "kind": "hw", "y": y, "model": code, "period": period, "horizon": horizon,
        "names": list(res.params_formatted.index), "formatted": [float(v) for v in res.params_formatted["param"]],
        "params": hw_params(res), "sse": float(res.sse), "paramsSse": float(mod._predict(h=0, **res.params).sse), "criteria": [float(res.sse), float(res.aic), float(res.aicc), float(res.bic)],
        "fitted": [float(v) for v in res.fittedvalues], "forecast": [float(v) for v in res.forecast(horizon)],
        "tightParams": hw_params(tight), "tightSse": float(tight.sse), "tightForecast": [float(v) for v in tight.forecast(horizon)],
    }


def ses_sse(y, alpha):
    level, total = y[0], 0.0
    for value in y:
        error = value - level
        total += error * error
        level += alpha * error
    return total


def theta_case(rng, period, points, horizon, theta, positive):
    y = series(rng, points, period or 4, positive)
    mod = ThetaModel(np.array(y), period=period, deseasonalize=period is not None)
    res = mod.fit()
    forecast = res.forecast(horizon, theta)
    bounds = res.prediction_intervals(horizon, theta)
    sarimax = SARIMAX(np.array(y), order=(0, 1, 1), trend="c")
    first = sarimax.fit(disp=False)
    tight_sigma = sarimax.fit(start_params=first.params, disp=False, maxiter=5000, pgtol=1e-12, factr=10.0)
    return {
        "kind": "theta", "y": y, "period": period, "horizon": horizon, "theta": theta,
        "seasonal": bool(mod._has_seasonality), "method": mod.method, "b0": float(res.params["b0"]),
        "alpha": float(res.params["alpha"]), "sigma2": float(res.sigma2), "oneStep": float(np.asarray(res._one_step)[0]),
        "seasonalFactors": [float(v) for v in res._seasonal],
        "forecast": [float(v) for v in forecast], "lower": [float(v) for v in bounds["lower"]], "upper": [float(v) for v in bounds["upper"]],
        "tightSigma2": float(np.asarray(tight_sigma.params)[-1]), "tightLlf": float(tight_sigma.llf), "llf": float(first.llf),
    }


def tight_theta_alpha(case):
    y = np.array(case["y"])
    if case["seasonal"]:
        factors = np.array(case["seasonalFactors"])
        season = factors[np.arange(len(y)) % case["period"]]
        y = y / season if case["method"].startswith("mul") else y - season
    refined = minimize_scalar(lambda a: ses_sse(y, a), bounds=SES_BOUNDS, method="bounded", options={"xatol": 1e-13})
    case["tightAlpha"] = float(refined.x)
    case["deseasonalized"] = [float(v) for v in y]
    return case


def main():
    warnings.simplefilter("ignore")
    rng = np.random.default_rng(SEED)
    cases = [ets_case(rng, *case) for case in ETS_CASES]
    cases += [hw_case(rng, *case) for case in HW_CASES]
    cases += [tight_theta_alpha(theta_case(rng, *case)) for case in THETA_CASES]
    cases += [{"kind": "normals", "seed": seed, "values": [float(v) for v in np.random.RandomState(seed).standard_normal(NORMAL_DRAWS)]}
              for seed in NORMAL_SEEDS]
    OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")


if __name__ == "__main__":
    main()
