# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "pandas==3.0.5", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for AUTOREG, from statsmodels' AutoReg (conditional least squares).

Writes tests/engine/fixtures/autoreg-reference.json, which tests/engine/test_autoreg.ts compares
the engine against. Each case is a generated AR series in column A and
`AutoReg(z, lags=p, trend=trend).fit()`: its params (the trend terms first, then each lag), and
`.predict(start=len(z), end=len(z) + horizon - 1)`, the forecasts.
Regenerate with:  uv run tests/tools/generate_autoreg_reference.py
"""

import json
import random
from pathlib import Path

import numpy as np
from statsmodels.tsa.ar_model import AutoReg

SEED = 1413
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "autoreg-reference.json"
TRENDS = ["c", "n", "ct", "t"]

rng = random.Random(SEED)


def stationary_coefficients(lags):
    while True:
        phis = [rng.uniform(-0.6, 0.6) for _ in range(lags)]
        roots = np.roots([1, *[-phi for phi in phis]]) if lags else np.array([])
        if np.all(np.abs(roots) < 0.95):
            return phis


def series(n, lags, trend):
    phis = stationary_coefficients(lags)
    level, slope = rng.uniform(-5, 20), rng.uniform(-0.5, 0.5)
    values = [rng.gauss(0, 1) for _ in range(lags)]
    for t in range(n + 50 - lags):
        mean = (level if "c" in trend else 0) + (slope * t if "t" in trend else 0)
        values.append(mean + sum(phi * values[-1 - k] for k, phi in enumerate(phis)) + rng.gauss(0, rng.choice([0.5, 1, 3])))
    return [round(value, rng.choice([2, 4, 6])) for value in values[-n:]]


def add_case(cases, z, lags, horizon, trend, written_trend=True, written_horizon=True):
    fit = AutoReg(np.array(z, dtype=float), lags=lags, trend=trend).fit()
    forecasts = fit.predict(start=len(z), end=len(z) + horizon - 1)
    arguments = [f"A1:A{len(z)}", str(lags)]
    if written_horizon or written_trend:
        arguments.append(str(horizon))
    if written_trend:
        arguments.append(f'"{trend}"')
    cases.append(
        {
            "formula": f"=AUTOREG({','.join(arguments)})",
            "values": [float(value) for value in z],
            "names": list(fit.model.exog_names),
            "params": [float(value) for value in fit.params],
            "forecasts": [float(value) for value in forecasts],
        }
    )


cases = []
add_case(cases, [1, 3, 2, 5, 4, 6, 5, 8, 7, 9], 1, 3, "c", written_trend=False)
add_case(cases, [1, 3, 2, 5, 4, 6, 5, 8, 7, 9], 1, 1, "c", written_trend=False, written_horizon=False)
# A series that never varies is still identified with a constant alone, or with one lag and no constant.
add_case(cases, [4, 4, 4, 4, 4, 4], 0, 2, "c")
add_case(cases, [4, 4, 4, 4, 4, 4], 1, 2, "n")
# Rank-deficient designs, which statsmodels solves by the pseudo-inverse's minimum-norm fit.
add_case(cases, [4, 4, 4, 4, 4, 4], 1, 2, "c")
add_case(cases, [2, 2, 2, 2, 2, 2, 2], 2, 3, "t")
add_case(cases, [1, 2, 3, 4], 1, 3, "ct")
add_case(cases, [1, 2, 3, 4, 5, 6, 7, 8], 2, 3, "ct")
add_case(cases, [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5], 3, 4, "c")
# No term at all: every forecast is 0.
add_case(cases, [1, 2, 3, 4], 0, 2, "n")
for index in range(40):
    trend = TRENDS[index % len(TRENDS)]
    lags = rng.randint(0 if trend != "n" else 1, 6)
    n = rng.randint(lags + 8, 120)
    add_case(cases, series(n, lags, trend), lags, rng.randint(1, 12), trend)

OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases -> {OUT}")
