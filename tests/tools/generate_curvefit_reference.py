# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference answers for CURVEFIT, from scipy.optimize.curve_fit (Levenberg-Marquardt).

Writes tests/engine/fixtures/curvefit-reference.json, which tests/engine/test_curvefit.ts compares the
engine against. Each case is generated data from one model with noise, the x in column B and y in
column A. scipy is run twice from the same start: with its default tolerances (`default`, whose
residual sum of squares the engine must not exceed) and with tight ones (`optimum`, the converged
answer the engine's estimates and standard errors are compared with). A case whose formula gives no
`initial` is fitted by scipy from the true parameters, so the engine's own default start is checked
to reach the same optimum.
Regenerate with:  uv run tests/tools/generate_curvefit_reference.py
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
from scipy.optimize import curve_fit

SEED = 1407
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "curvefit-reference.json"
TIGHT = 1e-13

rng = random.Random(SEED)

# name: (model argument, python curve, parameter names, a generator of true parameters, x range)
MODELS = {
    "exp": ('"exp"', lambda x, a, b: a * np.exp(b * x), lambda: [rng.uniform(0.5, 5), rng.uniform(-0.8, 0.8)], (0, 6)),
    "exp_offset": (
        '"exp_offset"',
        lambda x, a, b, c: a * np.exp(b * x) + c,
        lambda: [rng.choice([-1, 1]) * rng.uniform(2, 10), rng.uniform(-1, -0.2), rng.uniform(-5, 5)],
        (0, 8),
    ),
    "power": ('"power"', lambda x, a, b: a * x**b, lambda: [rng.uniform(0.5, 5), rng.uniform(-1.5, 2.5)], (0.5, 10)),
    "logistic": (
        '"logistic"',
        lambda x, top, k, mid: top / (1 + np.exp(-k * (x - mid))),
        lambda: [rng.uniform(5, 100), rng.uniform(0.4, 2), rng.uniform(3, 7)],
        (0, 10),
    ),
    "gompertz": (
        '"gompertz"',
        lambda x, a, b, c: a * np.exp(-b * np.exp(-c * x)),
        lambda: [rng.uniform(5, 100), rng.uniform(2, 8), rng.uniform(0.3, 1.2)],
        (0, 10),
    ),
    "michaelis_menten": (
        "LAMBDA(x,vmax,km,vmax*x/(km+x))",
        lambda x, vmax, km: vmax * x / (km + x),
        lambda: [rng.uniform(1, 50), rng.uniform(0.5, 5)],
        (0.1, 20),
    ),
    "sine": (
        "LAMBDA(x,a,w,c,a*SIN(w*x)+c)",
        lambda x, a, w, c: a * np.sin(w * x) + c,
        lambda: [rng.uniform(1, 5), rng.uniform(0.5, 2), rng.uniform(-3, 3)],
        (0, 10),
    ),
}

NAMES = {
    "exp": ["a", "b"],
    "exp_offset": ["a", "b", "c"],
    "power": ["a", "b"],
    "logistic": ["L", "k", "x0"],
    "gompertz": ["a", "b", "c"],
    "michaelis_menten": ["vmax", "km"],
    "sine": ["a", "w", "c"],
}


def written(value):
    return format(float(value), ".17g")


def residual_sum(curve, x, y, params):
    residuals = curve(x, *params) - y
    return float(np.dot(residuals, residuals))


def fitted(curve, x, y, start, **tolerances):
    popt, pcov = curve_fit(curve, x, y, p0=start, maxfev=100000, **tolerances)
    return popt, np.sqrt(np.diag(pcov))


def add_fit(cases, name, x, y, start, given_start):
    argument, curve, _, _ = MODELS[name]
    n = len(x)
    initial = ",{" + ",".join(written(value) for value in start) + "}" if given_start else ""
    default, _ = fitted(curve, x, y, start)
    optimum, errors = fitted(curve, x, y, start, ftol=TIGHT, xtol=TIGHT)
    cases.append(
        {
            "model": name,
            "formula": f"=CURVEFIT(A1:A{n},B1:B{n},{argument}{initial})",
            "rows": [[float(value), float(at)] for value, at in zip(y, x)],
            "names": NAMES[name],
            "optimum": [float(value) for value in optimum],
            "errors": [float(value) for value in errors],
            "defaultSum": residual_sum(curve, x, y, default),
            "optimumSum": residual_sum(curve, x, y, optimum),
        }
    )


def add_case(cases, name, given_start):
    _, curve, truth, (low, high) = MODELS[name]
    true_params = truth()
    n = rng.randint(len(true_params) + 3, 30)
    x = np.array(sorted(round(rng.uniform(low, high), 3) for _ in range(n)))
    clean = curve(x, *true_params)
    spread = float(np.std(clean)) or 1.0
    y = np.array([round(value + rng.gauss(0, rng.choice([0.01, 0.05, 0.15]) * spread), 6) for value in clean])
    start = [round(value * rng.uniform(0.7, 1.3), 3) for value in true_params] if given_start else true_params
    add_fit(cases, name, x, y, start, given_start)


cases = []
with warnings.catch_warnings():
    warnings.simplefilter("error")
    # The issue's examples: an exponential from (1, 1), and an exact logistic from (8, 0.5, 4).
    add_fit(cases, "exp", np.arange(6.0), np.array([1.0, 2.7, 7.4, 20.1, 54.6, 148.4]), [1, 1], True)
    issue_x = np.arange(10.0)
    add_fit(cases, "logistic", issue_x, 10 / (1 + np.exp(-(issue_x - 5))), [8, 0.5, 4], True)
    for model in MODELS:
        for index in range(8):
            # A LAMBDA starts from 1s, from which a sine finds another of its many minima; its cases give the start.
            add_case(cases, model, given_start=index % 2 == 0 or model == "sine")

OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases -> {OUT}")
