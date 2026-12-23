# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.2.6", "scipy==1.18.1", "statsmodels==0.15.0", "pandas==2.3.3"]
# ///
"""Reference answers for ETS.AUTO.

For each series, every component combination statsforecast's AutoETS tries by default, in its order (errors A and M;
trends N, then Ad and A; seasons N, A and M with a period up to 24; never an additive error with a multiplicative
season; multiplicative parts only over positive values), subject to ETS's own eligibility (a season only with two
periods of values), is fitted by statsmodels' ETSModel(...).fit() and then
refined by L-BFGS-B from that optimum to a tight tolerance, as tests/tools/generate_exponential_smoothing_reference.py
refines ETS. Each model's log-likelihoods (statsmodels' own and the refined one) and the refined fit's AIC, AICc and
BIC are recorded, with k the parameter count plus the scale, as statsmodels counts it.

Writes tests/engine/fixtures/ets-auto-reference.json, which tests/engine/test_etsAutoReference.ts compares the engine
against. Regenerate with:
    uv run tests/tools/generate_ets_auto_reference.py && yarn format
"""

import json
import math
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.optimize import minimize
from statsmodels.tsa.exponential_smoothing.ets import ETSModel

SEED = 398
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "ets-auto-reference.json"
TIGHT = {"maxiter": 20000, "maxfun": 200000, "ftol": 1e-15, "gtol": 1e-10}
LETTER = {"N": None, "A": "add", "M": "mul"}
# AutoETS's search order: error, trend, season, then the damped trend before the undamped one.
CODES = [e + t + s for e in "AM" for group in (("N",), ("Ad", "A")) for s in "NAM" for t in group if not (e == "A" and s == "M")]
# AutoETS (as R's ets) fits no seasonal model past this period.
MAX_SEASONAL_PERIOD = 24
# (period or None, points, shape): the shapes are drawn in series() below.
SERIES = [
    (4, 40, "multiplicative"),
    (4, 36, "additive"),
    (None, 40, "trend"),
    (None, 30, "negative"),
    (4, 32, "negative"),
    (4, 7, "multiplicative"),
    (6, 36, "damped"),
    (None, 25, "walk"),
]


def series(rng, period, points, shape):
    t = np.arange(points)
    m = period or 1
    wave = np.sin(2 * np.pi * t / max(m, 2) + rng.uniform(0, 6)) if period else np.zeros(points)
    noise = rng.normal(0, 1, points)
    if shape == "multiplicative":
        values = (50 + 0.8 * t) * (1 + 0.25 * wave) * np.exp(0.03 * noise)
    elif shape == "additive":
        values = 80 + 0.5 * t + 8 * wave + 1.5 * noise
    elif shape == "trend":
        values = 20 + 1.2 * t + 2 * noise
    elif shape == "negative":
        values = 0.3 * t - 4 + 3 * wave + noise
    elif shape == "damped":
        values = 60 + 20 * (1 - 0.9 ** t) + 5 * wave + noise
    else:
        values = 40 + np.cumsum(noise)
    return [float(v) for v in values]


def admitted(code, period, y):
    if code[-1] != "N" and (period is None or period > MAX_SEASONAL_PERIOD or len(y) < 2 * period):
        return False
    return "M" not in code or min(y) > 0


def model(code, period, y):
    trend = LETTER[code[1]]
    seasonal = LETTER[code[-1]]
    return ETSModel(pd.Series(y), error=LETTER[code[0]], trend=trend, damped_trend="d" in code, seasonal=seasonal,
                    seasonal_periods=period if seasonal else None)


def star(internal):
    values = [float(v) for v in internal]
    values[1] = values[1] / values[0]
    values[2] = values[2] / (1 - values[0])
    return values


def from_star(internal):
    values = list(internal)
    values[1] = values[1] * values[0]
    values[2] = values[2] * (1 - values[0])
    return values


def refined(mod, res):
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
    result = minimize(negative, start[free], method="L-BFGS-B", bounds=box, options=TIGHT)
    full = start.copy()
    full[free] = result.x
    return mod.smooth(mod._model_params(np.array(from_star(full))))


def criteria(llf, parameters, points):
    k = parameters + 1
    aicc = -2 * llf + 2 * k * points / (points - k - 1) if points - k - 1 > 0 else None
    return {"aic": -2 * llf + 2 * k, "aicc": aicc, "bic": -2 * llf + k * math.log(points)}


def candidate(code, period, y):
    mod = model(code, period, y)
    res = mod.fit(disp=False)
    tight = refined(mod, res)
    llf = max(float(res.llf), float(tight.llf))
    return {"code": code, "llf": float(res.llf), "tightLlf": llf, **criteria(llf, len(mod.param_names), len(y))}


def main():
    rng = np.random.default_rng(SEED)
    cases = []
    for period, points, shape in SERIES:
        y = series(rng, period, points, shape)
        models = [candidate(code, period, y) for code in CODES if admitted(code, period, y)]
        cases.append({"period": period, "shape": shape, "y": y, "models": models})
    OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        main()
