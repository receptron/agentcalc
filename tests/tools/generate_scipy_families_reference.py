# /// script
# requires-python = ">=3.10"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2", "mpmath==1.3.0"]
# ///
"""Reference answers for DIST and DIST.FIT over scipy.stats' families beyond Excel's, from scipy itself,
over parameters and samples drawn from a fixed seed.

values: for each family, parameter tuples drawn at random, and at each the pdf, cdf and sf at x placed
across (and outside) the support, and the ppf at q across (0, 1) and at its ends; null where scipy
answers inf or nan, which the engine answers #NUM!. truncnorm's cdf, sf and ppf are the exact values
(mpmath at 60 digits, at x standardised in doubles as the engine and scipy standardise it) instead:
they are differences of nearly equal tail masses, where scipy's own answers lose digits.

fits: samples of each location-scale family at several sizes, some rounded so values tie, fitted as
DIST.FIT fits them: dist.fit(x) (loc fitted), or dist.fit(x, floc=loc); rayleigh, pareto and genpareto
always with floc.
"params" is scipy's tuple and "loglik" numpy.sum of logpdf at it. scipy maximises cauchy's and
logistic's likelihoods, and every family with a shape but pareto, with general solvers that stop near the
maximum, so those are compared on loglik.

Writes tests/engine/fixtures/scipy-families-reference.json, which
tests/engine/test_scipyFamiliesReference.ts compares the engine against.
Regenerate with:  uv run tests/tools/generate_scipy_families_reference.py && yarn format
"""

import json
from pathlib import Path

import mpmath as mp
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
    "t": [lambda rng: rng.choice([rng.uniform(0.3, 3), rng.uniform(3, 60)])],
    "triang": [lambda rng: rng.choice([0.0, 1.0, rng.uniform(0, 1), rng.uniform(0, 1)])],
    "pareto": [lambda rng: rng.uniform(0.3, 8)],
    "genpareto": [lambda rng: rng.choice([0.0, rng.uniform(-0.9, -0.05), rng.uniform(0.05, 0.9)])],
    "genextreme": [lambda rng: rng.choice([0.0, rng.uniform(-0.9, -0.05), rng.uniform(0.05, 0.9)])],
    "truncnorm": [],
}
TRUNCATIONS = [lambda rng: (lambda a: [a, a + rng.uniform(0.1, 6)])(rng.uniform(-5, 3)), lambda rng: [8.0, 12.0], lambda rng: [-30.0, -25.0], lambda rng: [-1.0, 40.0]]
FITTED = ["cauchy", "laplace", "logistic", "uniform", "gumbel_r", "gumbel_l", "rayleigh", "t", "triang", "pareto", "genpareto", "genextreme", "truncnorm"]
HELD_AT_ZERO = ["rayleigh", "pareto", "genpareto"]


def finite(values):
    """Each value, or None where scipy answers inf or nan (the engine's #NUM!)."""
    return [float(v) if np.isfinite(v) else None for v in values]


def drawn_tuple(rng, family):
    shapes = [float(v) for v in TRUNCATIONS[rng.integers(len(TRUNCATIONS))](rng)] if family == "truncnorm" else [float(draw(rng)) for draw in SHAPES[family]]
    return shapes + [float(rng.uniform(-20, 20)), float(rng.choice([rng.uniform(0.01, 1), rng.uniform(1, 50)]))]


def xs_for(rng, dist, params):
    low, high = dist.ppf([1e-6, 1 - 1e-6], *params)
    inside = rng.uniform(low, high, X_PER_TUPLE - 4)
    loc, scale = params[-2], params[-1]
    outside = [loc - 3 * scale, loc + 40 * scale, loc, loc + scale]
    return [float(x) for x in np.concatenate([inside, outside])]


mp.mp.dps = 60
BISECTIONS = 220


def standard_quantile(q, a, b, low, mass):
    """The z in [a, b] with (Φ(z) − Φ(a)) / mass = q, by bisection to 60 digits."""
    if q in (0, 1):
        return a if q == 0 else b
    lower, upper = a, b
    for _ in range(BISECTIONS):
        middle = (lower + upper) / 2
        lower, upper = (middle, upper) if mp.ncdf(middle) - low < q * mass else (lower, middle)
    return (lower + upper) / 2


def exact_truncnorm(case):
    """truncnorm's cdf, sf and ppf from Φ at 60 digits."""
    a, b, loc, scale = (mp.mpf(p) for p in case["params"])
    low, high = mp.ncdf(a), mp.ncdf(b)
    mass = high - low
    loc_float, scale_float = case["params"][2:]
    clipped = lambda x: min(max(mp.mpf((x - loc_float) / scale_float), a), b)
    case["cdf"] = [float((mp.ncdf(clipped(x)) - low) / mass) for x in case["x"]]
    case["sf"] = [float((high - mp.ncdf(clipped(x))) / mass) for x in case["x"]]
    case["ppf"] = [float(loc + scale * standard_quantile(mp.mpf(q), a, b, low, mass)) for q in case["q"]]
    return case


def value_case(rng, family):
    dist = getattr(st, family)
    params = drawn_tuple(rng, family)
    xs = xs_for(rng, dist, params)
    case = {
        "dist": family,
        "params": params,
        "x": xs,
        "pdf": finite(dist.pdf(xs, *params)),
        "cdf": finite(dist.cdf(xs, *params)),
        "sf": finite(dist.sf(xs, *params)),
        "q": QS,
        "ppf": finite(dist.ppf(QS, *params)),
    }
    return exact_truncnorm(case) if family == "truncnorm" else case


def sample(rng, family, size):
    dist = getattr(st, family)
    loc, scale = float(rng.uniform(-30, 30)), float(rng.choice([rng.uniform(0.05, 1), rng.uniform(1, 40)]))
    if family in HELD_AT_ZERO:
        loc = 0.0
    shapes = drawn_tuple(rng, family)[:-2]
    if family == "genpareto":
        shapes = [float(rng.uniform(-0.4, 0.4))]
    values = dist.rvs(*shapes, loc=loc, scale=scale, size=size, random_state=rng)
    if rng.random() < 0.3:
        values = np.round(values, 1 if scale > 1 else 3)
    return values[values > 0] if family in HELD_AT_ZERO else values


def chosen_loc(rng, family, values):
    if family in HELD_AT_ZERO:
        return 0.0 if rng.random() < 0.7 else float(np.round(values.min() - rng.uniform(0.01, 2), 3))
    if rng.random() < 0.7:
        return None
    if family == "uniform":
        return float(np.round(values.min() - rng.uniform(0, 2), 3))
    return float(np.round(np.median(values) + rng.normal(0, np.std(values) / 4), 3))


# t's likelihood tends to -inf as df -> 0 and to the normal's as df -> inf, so it has a maximum at a
# finite df exactly when some df beats the normal limit; these dfs, each fitted for loc and scale, probe it.
T_PROBE_DFS = [0.5, 1, 2, 3, 5, 8, 13, 21, 34, 55, 100, 300, 1000]
# A df beats the normal limit only by more than this share of its loglik: rounding stays far below.
T_LIMIT_MARGIN = 1e-9


def t_peak(values, loc):
    """The normal limit's highest loglik (loc held if given) and whether some finite df beats it."""
    centre = np.mean(values) if loc is None else loc
    limit = float(np.sum(st.norm.logpdf(values, centre, np.sqrt(np.mean((values - centre) ** 2)))))
    fixed = (lambda df: st.t.fit(values, f0=df)) if loc is None else (lambda df: st.t.fit(values, f0=df, floc=loc))
    best = max(float(np.sum(st.t.logpdf(values, *fixed(df)))) for df in T_PROBE_DFS)
    return {"normal_limit": limit, "finite_peak": bool(best > limit + T_LIMIT_MARGIN * abs(limit))}


def fit_case(rng, family, values):
    dist = getattr(st, family)
    loc = chosen_loc(rng, family, values)
    params = dist.fit(values) if loc is None else dist.fit(values, floc=loc)
    params = [float(p) for p in params]
    loglik = float(np.sum(dist.logpdf(values, *params)))
    if not np.isfinite(loglik):
        print(f"skipped: scipy's {family} fit of {len(values)} values has loglik {loglik}")
        return None
    case = {"dist": family, "data": [float(v) for v in values], "loc": loc, "params": params, "loglik": loglik}
    return {**case, **t_peak(np.asarray(values), loc)} if family == "t" else case


def fits(rng):
    cases = []
    for family in FITTED:
        for size in SIZES:
            for _ in range(CASES_PER_SIZE):
                values = sample(rng, family, size)
                if len(values) >= 3 and np.ptp(values) > 0:
                    case = fit_case(rng, family, values)
                    if case is not None:
                        cases.append(case)
    return cases


def main():
    rng = np.random.default_rng(SEED)
    values = [value_case(rng, family) for family in SHAPES for _ in range(TUPLES_PER_FAMILY)]
    fixture = {"seed": SEED, "scipy": "1.18.1", "numpy": "2.5.2", "values": values, "fits": fits(rng)}
    OUT.write_text(json.dumps(fixture, indent=1, allow_nan=False) + "\n")
    print(f"seed {SEED}: {len(values)} value cases, {len(fixture['fits'])} fits -> {OUT}")


if __name__ == "__main__":
    main()
