# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference values for PACF, CCF and ADFULLER, from statsmodels itself:
statsmodels.tsa.stattools.pacf (methods "ywadjusted", "ywmle" and "ols"), ccf (adjusted and not,
direct correlation) and adfuller (each regression "c", "ct", "ctt", "n"; autolag "AIC", "BIC",
"t-stat" and None), with mackinnonp and mackinnoncrit at chosen points so the MacKinnon tables
are checked on their own, both p branches and both clipped ends included.

Writes tests/engine/fixtures/time-series-diagnostics-reference.json, which
tests/engine/test_timeSeriesDiagnostics.ts compares the engine against.
Regenerate with:  uv run tests/tools/generate_time_series_diagnostics_reference.py
"""

import json
import math
import random
from pathlib import Path

import numpy as np
from statsmodels.tsa.adfvalues import mackinnoncrit, mackinnonp
from statsmodels.tsa.stattools import adfuller, ccf, pacf

PACF_METHODS = ["ywadjusted", "ywmle", "ols"]
REGRESSIONS = ["c", "ct", "ctt", "n"]
AUTOLAGS = ["AIC", "BIC", "t-stat", None]


def ar_series(rng, length, phis, drift=0.0, scale=5.0, level=50.0):
    """An autoregressive series with a drift, rounded to cents as a sheet would hold it."""
    values = []
    for t in range(length):
        past = sum(phi * (values[-1 - k] - level - drift * (t - 1 - k)) for k, phi in enumerate(phis) if len(values) > k)
        values.append(level + drift * t + past + rng.gauss(0, scale))
    return [round(v, 2) for v in values]


def random_walk(rng, length, drift=0.0):
    values = [100.0]
    for _ in range(length - 1):
        values.append(values[-1] + drift + rng.gauss(0, 1))
    return [round(v, 2) for v in values]


def any_series(rng, length):
    kind = rng.choice(["ar1", "ar2", "walk", "trend"])
    if kind == "ar1":
        return ar_series(rng, length, [rng.uniform(-0.9, 0.9)])
    if kind == "ar2":
        return ar_series(rng, length, [rng.uniform(-0.5, 0.8), rng.uniform(-0.4, 0.3)])
    if kind == "walk":
        return random_walk(rng, length, rng.choice([0.0, 0.3]))
    return ar_series(rng, length, [rng.uniform(0, 0.6)], drift=rng.uniform(0.2, 1.5))


def pacf_cases(rng):
    cases = []
    for _ in range(24):
        values = any_series(rng, rng.randint(6, 90))
        method = rng.choice(PACF_METHODS)
        nlags = None if rng.random() < 0.3 else rng.randint(1, len(values) // 2)
        expected = pacf(np.array(values), nlags=nlags, method=method)
        cases.append({"fn": "PACF", "values": values, "nlags": nlags, "method": method, "expected": [float(v) for v in expected]})
    return cases


def ccf_cases(rng):
    cases = []
    for _ in range(16):
        length = rng.randint(3, 60)
        x = any_series(rng, length)
        shift = rng.randint(0, 3)
        y = [round(x[max(t - shift, 0)] * 0.5 + rng.gauss(0, 3), 2) for t in range(length)]
        adjusted = rng.random() < 0.6
        nlags = None if rng.random() < 0.4 else rng.randint(1, length)
        expected = ccf(np.array(x), np.array(y), adjusted=adjusted, fft=False, nlags=nlags)
        cases.append({"fn": "CCF", "x": x, "y": y, "nlags": nlags, "adjusted": adjusted, "expected": [float(v) for v in expected]})
    return cases


def adf_case(values, maxlag, regression, autolag):
    adf, p, usedlag, nobs, crit = adfuller(np.array(values), maxlag=maxlag, regression=regression, autolag=autolag, result_object=False)[:5]
    expected = [float(adf), float(p), int(usedlag), int(nobs), float(crit["1%"]), float(crit["5%"]), float(crit["10%"])]
    return {"fn": "ADFULLER", "values": values, "maxlag": maxlag, "regression": regression, "autolag": autolag, "expected": expected}


def adf_cases(rng):
    cases = []
    for regression in REGRESSIONS:
        for autolag in AUTOLAGS:
            for _ in range(3):
                values = any_series(rng, rng.randint(12, 160))
                ntrend = 0 if regression == "n" else len(regression)
                maxlag = None if rng.random() < 0.5 else rng.randint(0, len(values) // 2 - ntrend - 1)
                cases.append(adf_case(values, maxlag, regression, autolag))
    # A long white noise, far below MacKinnon's smallest tabulated statistic (p 0), and an
    # explosive series, far above the largest (p 1).
    cases.append(adf_case([round(rng.gauss(0, 1), 3) for _ in range(400)], 0, "c", None))
    explosive = [1.0]
    for _ in range(40):
        explosive.append(round(explosive[-1] * 1.08 + rng.gauss(0, 0.1), 4))
    cases.append(adf_case(explosive, None, "c", "AIC"))
    return cases


def mackinnon_cases():
    cases = []
    for regression in REGRESSIONS:
        # Ordinary points, then the surfaces' own edges: where the small-p polynomial gives way to the
        # large-p one, and the clipped ends, each of which belongs to the inside.
        edges = [-1.04, -1.61, -2.89, -3.21, -19.04, -18.83, -16.18, -17.17, 2.74, 0.7, 0.54]
        for stat in [-30.0, -19.5, -6.0, -4.2, -3.3, -2.9, -2.0, -1.2, -0.5, 0.0, 0.6, 1.0, 2.0, 3.5, *edges]:
            cases.append({"fn": "MACKINNONP", "regression": regression, "stat": stat, "expected": float(mackinnonp(stat, regression=regression, N=1))})
        for nobs in [5, 20, 100, 1000]:
            crit = mackinnoncrit(N=1, regression=regression, nobs=nobs)
            cases.append({"fn": "MACKINNONCRIT", "regression": regression, "nobs": nobs, "expected": [float(v) for v in crit]})
    return cases


def main():
    rng = random.Random(1235)
    cases = pacf_cases(rng) + ccf_cases(rng) + adf_cases(rng) + mackinnon_cases()
    for case in cases:
        assert all(math.isfinite(v) for v in np.ravel(case["expected"])), case
    path = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "time-series-diagnostics-reference.json"
    path.write_text(json.dumps(cases, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {path}")


if __name__ == "__main__":
    main()
