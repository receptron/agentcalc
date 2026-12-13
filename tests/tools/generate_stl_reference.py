# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0", "pandas"]
# ///
"""Expected values for STL and MSTL, from statsmodels 0.15.0.

STL: STL(y, period, seasonal, trend, low_pass, robust).fit(inner_iter, outer_iter), its trend, seasonal, resid and
weights. MSTL: MSTL(y, periods, windows, lmbda, iterate, stl_kwargs={"robust": robust}).fit(), its trend, seasonal
columns, resid and weights, with the periods it kept. Run: uv run tests/tools/generate_stl_reference.py
"""

import json
import pathlib

import numpy as np
from statsmodels.tsa.seasonal import MSTL, STL

SEED = 1656
OUT = pathlib.Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "stl-reference.json"

# (period, points, options, fit options, outliers)
STL_CASES = [
    (2, 4, {}, {}, False),
    (2, 9, {}, {}, False),
    (3, 6, {}, {}, False),
    (4, 8, {}, {}, False),
    (4, 41, {}, {}, False),
    (7, 60, {"robust": True}, {}, True),
    (7, 120, {}, {}, True),
    (12, 24, {}, {}, False),
    (12, 97, {"seasonal": 13}, {}, False),
    (12, 144, {"robust": True, "seasonal": 9, "trend": 25, "low_pass": 15}, {}, True),
    (12, 100, {}, {"inner_iter": 3, "outer_iter": 2}, True),
    (5, 53, {"seasonal": 3, "trend": 7}, {}, False),
    (24, 300, {"robust": True}, {"inner_iter": 1, "outer_iter": 4}, True),
    (52, 260, {}, {}, False),
    (6, 30, {"seasonal": 101}, {}, False),
    (6, 30, {"trend": 99, "low_pass": 99}, {}, True),
]

# (periods, points, windows, lmbda, iterate, robust, positive)
MSTL_CASES = [
    ([12], 120, None, None, 2, False, False),
    ([7, 30], 200, None, None, 2, False, False),
    ([30, 7], 200, [13, 9], None, 3, False, False),
    ([24, 168], 700, None, None, 2, False, False),
    ([12, 4], 100, None, 0.5, 2, True, True),
    ([12], 96, None, "auto", 2, False, True),
    ([5, 12], 60, None, 0, 1, False, True),
    ([6, 40], 70, None, None, 2, False, False),
]


def series(rng, points, periods, outliers, positive):
    t = np.arange(points)
    y = 50 + 0.05 * t + rng.normal(0, 1, points)
    for period in periods:
        y = y + rng.uniform(2, 8) * np.sin(2 * np.pi * t / period + rng.uniform(0, 6))
    if outliers:
        spots = rng.choice(points, size=max(1, points // 25), replace=False)
        y[spots] += rng.choice([-1, 1], size=spots.size) * rng.uniform(15, 30, size=spots.size)
    return np.abs(y) + 1 if positive else y


def stl_case(rng, period, points, options, fit_options, outliers):
    y = series(rng, points, [period], outliers, False)
    res = STL(y, period, **options).fit(**fit_options)
    return {
        "kind": "stl",
        "y": y.tolist(),
        "period": period,
        "options": options,
        "fit": fit_options,
        "trend": res.trend.tolist(),
        "seasonal": res.seasonal.tolist(),
        "resid": res.resid.tolist(),
        "weights": res.weights.tolist(),
    }


def mstl_case(rng, periods, points, windows, lmbda, iterate, robust, positive):
    y = series(rng, points, periods, robust, positive)
    model = MSTL(y, periods=periods, windows=windows, lmbda=lmbda, iterate=iterate, stl_kwargs={"robust": robust})
    res = model.fit()
    seasonal = np.atleast_2d(np.asarray(res.seasonal).T)
    return {
        "kind": "mstl",
        "y": y.tolist(),
        "periods": periods,
        "windows": windows,
        "lmbda": lmbda,
        "iterate": iterate,
        "robust": robust,
        "kept": [int(p) for p in model.periods],
        "estimatedLambda": model.est_lmbda,
        "trend": np.asarray(res.trend).tolist(),
        "seasonal": seasonal.tolist(),
        "resid": np.asarray(res.resid).tolist(),
        "weights": np.asarray(res.weights).tolist(),
    }


def main():
    rng = np.random.default_rng(SEED)
    cases = [stl_case(rng, *case) for case in STL_CASES]
    cases += [mstl_case(rng, *case) for case in MSTL_CASES]
    OUT.write_text(json.dumps({"seed": SEED, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
