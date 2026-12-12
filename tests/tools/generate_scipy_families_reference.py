# /// script
# requires-python = ">=3.10"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2"]
# ///
"""Reference answers for DIST and DIST.FIT over scipy.stats' families beyond Excel's, from scipy itself,
over parameters and samples drawn from a fixed seed.

values: for each family, parameter tuples drawn at random, and at each the pdf, cdf and sf at x placed
across (and outside) the support, and the ppf at q across (0, 1) and at its ends; null where scipy
answers inf or nan, which the engine answers #NUM!.

fits: samples of each location-scale family at several sizes, some rounded so values tie, fitted as
DIST.FIT fits them: dist.fit(x) (loc fitted), or dist.fit(x, floc=loc); rayleigh always with floc.
"params" is scipy's tuple and "loglik" numpy.sum of logpdf at it. scipy maximises cauchy's and
logistic's likelihoods with general solvers that stop near the maximum, so those are compared on loglik.

Writes tests/engine/fixtures/scipy-families-reference.json, which
tests/engine/test_scipyFamiliesReference.ts compares the engine against.
Regenerate with:  uv run tests/tools/generate_scipy_families_reference.py && yarn format
"""

import json
from pathlib import Path

import numpy as np
import scipy.stats as st

SEED = 20261214
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "scipy-families-reference.json"
TUPLES_PER_FAMILY = 6
X_PER_TUPLE = 14
QS = [0, 1e-300, 1e-12, 1e-6, 0.01, 0.1, 0.25, 0.3, 0.45, 0.5, 0.55, 0.65, 0.7, 0.9, 0.99, 1 - 1e-9, 1]
SIZES = [3, 5, 12, 30, 100, 400]
CASES_PER_SIZE = 3

SHAPES = {
    "norm": [],
    "lognorm": [lambda rng: rng.uniform(0.1, 2.5)],
    "expon": [],
    "gamma": [lambda rng: rng.choice([rng.uniform(0.2, 1), rng.uniform(1, 30)])],
    "weibull_min": [lambda rng: rng.choice([rng.uniform(0.3, 1), rng.uniform(1, 8)])],
    "cauchy": [],
    "laplace": [],
    "logistic": [],
    "uniform": [],
    "gumbel_r": [],
    "gumbel_l": [],
    "rayleigh": [],
}
FITTED = ["cauchy", "laplace", "logistic", "uniform", "gumbel_r", "gumbel_l", "rayleigh"]


def finite(values):
    """Each value, or None where scipy answers inf or nan (the engine's #NUM!)."""
    return [float(v) if np.isfinite(v) else None for v in values]


def drawn_tuple(rng, family):
    shapes = [float(draw(rng)) for draw in SHAPES[family]]
    return shapes + [float(rng.uniform(-20, 20)), float(rng.choice([rng.uniform(0.01, 1), rng.uniform(1, 50)]))]


def xs_for(rng, dist, params):
    low, high = dist.ppf([1e-6, 1 - 1e-6], *params)
    inside = rng.uniform(low, high, X_PER_TUPLE - 4)
    loc, scale = params[-2], params[-1]
    outside = [loc - 3 * scale, loc + 40 * scale, loc, loc + scale]
    return [float(x) for x in np.concatenate([inside, outside])]


def value_case(rng, family):
    dist = getattr(st, family)
    params = drawn_tuple(rng, family)
    xs = xs_for(rng, dist, params)
    return {
        "dist": family,
        "params": params,
        "x": xs,
        "pdf": finite(dist.pdf(xs, *params)),
        "cdf": finite(dist.cdf(xs, *params)),
        "sf": finite(dist.sf(xs, *params)),
        "q": QS,
        "ppf": finite(dist.ppf(QS, *params)),
    }


def sample(rng, family, size):
    dist = getattr(st, family)
    loc, scale = float(rng.uniform(-30, 30)), float(rng.choice([rng.uniform(0.05, 1), rng.uniform(1, 40)]))
    if family == "rayleigh":
        loc = 0.0
    values = dist.rvs(loc=loc, scale=scale, size=size, random_state=rng)
    if rng.random() < 0.3:
        values = np.round(values, 1)
    return values[values > 0] if family == "rayleigh" else values


def chosen_loc(rng, family, values):
    if family == "rayleigh":
        return 0.0 if rng.random() < 0.7 else float(np.round(values.min() - rng.uniform(0.01, 2), 3))
    if rng.random() < 0.7:
        return None
    if family == "uniform":
        return float(np.round(values.min() - rng.uniform(0, 2), 3))
    return float(np.round(np.median(values) + rng.normal(0, np.std(values) / 4), 3))


def fit_case(rng, family, values):
    dist = getattr(st, family)
    loc = chosen_loc(rng, family, values)
    params = dist.fit(values) if loc is None else dist.fit(values, floc=loc)
    params = [float(p) for p in params]
    return {"dist": family, "data": [float(v) for v in values], "loc": loc, "params": params, "loglik": float(np.sum(dist.logpdf(values, *params)))}


def fits(rng):
    cases = []
    for family in FITTED:
        for size in SIZES:
            for _ in range(CASES_PER_SIZE):
                values = sample(rng, family, size)
                if len(values) >= 3 and np.ptp(values) > 0:
                    cases.append(fit_case(rng, family, values))
    return cases


def main():
    rng = np.random.default_rng(SEED)
    values = [value_case(rng, family) for family in SHAPES for _ in range(TUPLES_PER_FAMILY)]
    fixture = {"seed": SEED, "scipy": "1.18.1", "numpy": "2.5.2", "values": values, "fits": fits(rng)}
    OUT.write_text(json.dumps(fixture, indent=1, allow_nan=False) + "\n")
    print(f"seed {SEED}: {len(values)} value cases, {len(fixture['fits'])} fits -> {OUT}")


if __name__ == "__main__":
    main()
