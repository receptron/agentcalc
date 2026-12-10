# /// script
# requires-python = ">=3.10"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2"]
# ///
"""Reference answers for DIST.FIT, KS.1SAMP and the one-sample KS.TEST, from scipy itself, over samples
drawn from a fixed seed.

fits: a sample of each family ("norm", "lognorm", "expon", "gamma", "weibull_min") at several sizes,
some rounded so that values tie, fitted as scipy fits them: norm.fit(x) (or with floc), the others with
floc (0, or another value below the sample). "params" is scipy's tuple, "loglik" numpy.sum of logpdf at
it, "aic" 2k - 2 loglik, "ks" scipy.stats.kstest(x, dist.cdf, args=params) as [statistic, pvalue].
scipy fits weibull_min with floc by a general optimizer, so its parameters stop near the maximum, not on
it: "root" holds the shape solving the score equation (brentq to the last bits), its scale, loglik and
kstest there, which the engine is compared to.

kstwo: scipy.stats.kstwo.sf(d, n) over (n, d) chosen to reach each of scipy's branches (Ruben-Gambino
ends, Durbin matrix, Pomeranz, Pelz-Good, twice Smirnov), with smirnov: scipy.special.smirnov(n, d).

Writes tests/engine/fixtures/dist-fit-reference.json, which tests/engine/test_distFitReference.ts
compares the engine against.
Regenerate with:  uv run tests/tools/generate_dist_fit_reference.py && yarn format
"""

import json
from pathlib import Path

import numpy as np
import scipy.special as sp
import scipy.stats as st
from scipy import optimize

SEED = 20261213
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "dist-fit-reference.json"
SIZES = [2, 3, 5, 12, 30, 100, 400]
CASES_PER_SIZE = 4
GRID_POINTS = 700
FAMILIES = {
    "norm": st.norm,
    "lognorm": st.lognorm,
    "expon": st.expon,
    "gamma": st.gamma,
    "weibull_min": st.weibull_min,
}
FREE_SHAPES = {"norm": 0, "lognorm": 1, "expon": 0, "gamma": 1, "weibull_min": 1}


def sample(rng, family, size):
    draws = {
        "norm": lambda: rng.normal(rng.uniform(-50, 50), rng.uniform(0.1, 20), size),
        "lognorm": lambda: rng.lognormal(rng.uniform(-2, 3), rng.uniform(0.1, 1.5), size),
        "expon": lambda: rng.exponential(rng.uniform(0.1, 30), size),
        "gamma": lambda: rng.gamma(rng.uniform(0.3, 12), rng.uniform(0.1, 10), size),
        "weibull_min": lambda: rng.weibull(rng.uniform(0.4, 6), size) * rng.uniform(0.1, 40),
    }
    values = draws[family]()
    if rng.random() < 0.3:
        values = np.round(values, 1)
    if family != "norm":
        values = values[values > 0]
    return values


def chosen_loc(rng, family, values):
    if family == "norm":
        return None if rng.random() < 0.7 else float(np.round(values.mean() + rng.normal(0, 1), 3))
    if rng.random() < 0.7:
        return 0.0
    return float(np.round(values.min() - rng.uniform(0.01, 2), 3))


def weibull_root(values, loc):
    shifted = values - loc
    largest = shifted.max()
    logs = np.log(shifted / largest)  # the score does not change when the data are scaled, and powers stay at most 1

    def score(c):
        powers = np.exp(c * logs)
        return np.sum(powers * logs) / np.sum(powers) - 1 / c - logs.mean()

    c = optimize.brentq(score, 1e-3, 1e3, xtol=1e-300, rtol=8.9e-16, maxiter=1000)
    return c, float(largest * np.mean(np.exp(c * logs)) ** (1 / c))


def fit_case(rng, family, values):
    dist = FAMILIES[family]
    loc = chosen_loc(rng, family, values)
    if family == "norm":
        params = dist.fit(values) if loc is None else dist.fit(values, floc=loc)
    else:
        params = dist.fit(values, floc=loc)
    params = [float(p) for p in params]
    free = FREE_SHAPES[family] + 1 + (1 if family == "norm" and loc is None else 0)
    loglik = float(np.sum(dist.logpdf(values, *params)))
    ks = st.kstest(values, dist.cdf, args=tuple(params))
    case = {
        "dist": family,
        "data": [float(v) for v in values],
        "loc": loc,
        "params": params,
        "loglik": loglik,
        "aic": 2 * free - 2 * loglik,
        "ks": [float(ks.statistic), float(ks.pvalue)],
    }
    if family == "weibull_min":
        c, scale = weibull_root(values, loc)
        root = [c, loc, scale]
        root_ll = float(np.sum(dist.logpdf(values, *root)))
        root_ks = st.kstest(values, dist.cdf, args=tuple(root))
        case["root"] = {"params": root, "loglik": root_ll, "aic": 2 * free - 2 * root_ll, "ks": [float(root_ks.statistic), float(root_ks.pvalue)]}
    return case


def fits(rng):
    cases = []
    for family in FAMILIES:
        for size in SIZES:
            for _ in range(CASES_PER_SIZE):
                values = sample(rng, family, size)
                if len(values) >= 2 and np.ptp(values) > 0:
                    cases.append(fit_case(rng, family, values))
    return cases


def grid(rng):
    points = []
    for _ in range(GRID_POINTS):
        n = int(rng.choice([1, 2, 3, 5, 8, 12, 20, 50, 100, 139, 140, 141, 300, 1000, 5000, 20000, int(rng.integers(1, 200))]))
        d = float(rng.choice([rng.random(), rng.random() * 0.3, rng.random() / np.sqrt(n), (0.5 + rng.random()) / n, 1 - rng.random() / n]))
        d = min(max(d, 1e-9), 1 - 1e-12)
        points.append([n, d, float(st.kstwo.sf(d, n)), float(sp.smirnov(n, d))])
    return points


def main():
    rng = np.random.default_rng(SEED)
    fixture = {"seed": SEED, "scipy": "1.18.1", "numpy": "2.5.2", "fits": fits(rng), "kstwo": grid(rng)}
    OUT.write_text(json.dumps(fixture, indent=1) + "\n")
    print(f"seed {SEED}: {len(fixture['fits'])} fits, {len(fixture['kstwo'])} kstwo points -> {OUT}")


if __name__ == "__main__":
    main()
