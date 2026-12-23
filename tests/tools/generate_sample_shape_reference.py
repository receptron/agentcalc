# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.2.6", "scipy==1.18.1"]
# ///
"""Reference answers for ECDF, LMOMENTS, BARNARD.TEST and BOSCHLOO.TEST.

ECDF: scipy.stats.ecdf(sample).cdf (quantiles and probabilities, and evaluate(x) at given points) with the DKW
band of statsmodels' empirical_distribution._conf_set (alpha = 1 - confidence), its n the sample's size. LMOMENTS: scipy.stats.lmoment
(sample, order=[1..n], standardize). BARNARD.TEST and BOSCHLOO.TEST: scipy.stats.barnard_exact(table,
alternative, pooled) and boschloo_exact(table, alternative), statistic and p-value. Samples and tables are drawn
from a fixed seed: ties, small and large tables, and columns far from even. Fixed cases follow: a constant decimal
sample, and high orders, extreme scales and a cancelling sum whose L-moments are taken exactly (scipy's formula in fractions, its
float sum losing their digits), and tables with a narrow peak near the end of the success probability, a column
of zeros, or a region of many success counts.

Writes tests/engine/fixtures/sample-shape-reference.json, which tests/engine/test_sampleShapeReference.ts compares
the engine against. Regenerate with:
    uv run tests/tools/generate_sample_shape_reference.py && yarn format
"""

import json
import math
import random
from fractions import Fraction
from pathlib import Path

import numpy as np
from scipy import stats

SEED = 20261225
ECDF_CASES = 40
LMOMENT_CASES = 60
TABLE_CASES = 60
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "sample-shape-reference.json"
ALTERNATIVES = ["two-sided", "less", "greater"]


def number_or_none(value):
    value = float(value)
    return value if math.isfinite(value) else None


def drawn_sample(rng):
    n = rng.choice([1, 2, 3, 5, rng.randint(6, 40), rng.randint(40, 300)])
    if rng.random() < 0.3:
        return [float(rng.randint(0, 6)) for _ in range(n)]
    shape = rng.choice(["normal", "exponential", "uniform"])
    draw = {"normal": lambda: rng.gauss(10, 3), "exponential": lambda: rng.expovariate(0.5), "uniform": lambda: rng.uniform(-5, 5)}[shape]
    return [draw() for _ in range(n)]


def dkw_band(cdf, nobs, alpha):
    """statsmodels' _conf_set, with nobs the sample's size: _conf_set takes it as len(F), the sample's size only
    when F is evaluated at every point of the sample."""
    epsilon = np.sqrt(np.log(2.0 / alpha) / (2 * nobs))
    return np.clip(cdf - epsilon, 0, 1), np.clip(cdf + epsilon, 0, 1)


def ecdf_case(rng):
    sample = drawn_sample(rng)
    confidence = rng.choice([0.95, 0.9, 0.99, 0.5])
    result = stats.ecdf(np.array(sample)).cdf
    at = [rng.uniform(min(sample) - 1, max(sample) + 1) for _ in range(rng.randint(1, 6))] + [sample[0]]
    if rng.random() < 0.5:
        xs, cdf = list(result.quantiles), list(result.probabilities)
        given = None
    else:
        xs, cdf, given = at, list(result.evaluate(np.array(at))), at
    lower, upper = dkw_band(np.array(cdf), len(sample), 1 - confidence)
    rows = [[float(x), float(f), float(lo), float(hi)] for x, f, lo, hi in zip(xs, cdf, lower, upper)]
    return {"kind": "ecdf", "sample": sample, "x": given, "confidence": confidence, "rows": rows}


def lmoment_case(rng):
    sample = drawn_sample(rng)
    return scipy_lmoment_case(sample, rng.choice([1, 2, 4, 4, 6]), rng.random() < 0.7)


def scipy_lmoment_case(sample, orders, standardize):
    moments = stats.lmoment(np.array(sample), order=list(range(1, orders + 1)), standardize=standardize)
    moments = [number_or_none(m) for m in np.atleast_1d(moments)]
    return {"kind": "lmoment", "source": "scipy", "sample": sample, "orders": orders, "standardize": standardize, "moments": moments}


def exact_lmoments(sample, orders, standardize):
    """scipy.stats.lmoment's formula over the floats' exact values: b_r, then sum_r p*_kr b_r."""
    xs = sorted(Fraction(x) for x in sample)
    n = len(xs)
    b = [sum(math.comb(j, r) * x for j, x in enumerate(xs)) / math.comb(n - 1, r) / n for r in range(orders)]
    moments = [sum((-1) ** (k - r) * math.comb(k, r) * math.comb(k + r, r) * b[r] for r in range(k + 1)) for k in range(orders)]
    return [float(m / moments[1]) if standardize and k >= 2 else float(m) for k, m in enumerate(moments)]


def exact_lmoment_case(sample, orders, standardize):
    moments = exact_lmoments(sample, orders, standardize)
    return {"kind": "lmoment", "source": "exact", "sample": sample, "orders": orders, "standardize": standardize, "moments": moments}


def fixed_lmoment_cases(rng):
    uneven = [round(rng.gauss(0, 1) ** 3 * 10, 3) for _ in range(20)]
    return [
        scipy_lmoment_case([0.1] * 10, 4, True),
        exact_lmoment_case([1e6 + k for k in range(20)], 20, True),
        exact_lmoment_case([float(k) for k in range(20)], 20, False),
        exact_lmoment_case(uneven, 20, True),
        exact_lmoment_case([x + 1e6 for x in uneven], 20, False),
        exact_lmoment_case([1e307, 2e307, 3e307, 4e307], 4, False),
        exact_lmoment_case([1e307, 2e307, 3e307, 4e307], 4, True),
        exact_lmoment_case([0.0] * 10 + [1.0] * 10, 20, True),
        exact_lmoment_case([0.0] * 10 + [1e307] * 10, 20, True),
        exact_lmoment_case([-1e16, 2.0, 1e16], 1, True),
        exact_lmoment_case([-1e308, -1e308, 1.0, 1e308, 1e308], 1, True),
        exact_lmoment_case([-9e307, -9e307, 1.0, 4.5e307, 4.5e307, 4.5e307, 4.5e307], 1, True),
        exact_lmoment_case([-1e17, -1e17, -1e17, 16.0, 16.0, 1e17, 1e17, 1e17], 1, True),
    ]


def table_case(rng):
    big = rng.random() < 0.2
    top = 60 if big else 12
    table = [[rng.randint(0, top), rng.randint(0, top)], [rng.randint(0, top), rng.randint(0, top)]]
    return table_case_of(table, rng.choice(ALTERNATIVES), rng.random() < 0.7)


def table_case_of(table, alternative, pooled):
    barnard = stats.barnard_exact(table, alternative=alternative, pooled=pooled)
    boschloo = stats.boschloo_exact(table, alternative=alternative)
    return {
        "kind": "table",
        "table": table,
        "alternative": alternative,
        "pooled": pooled,
        "barnard": [number_or_none(barnard.statistic), number_or_none(barnard.pvalue)],
        "boschloo": [number_or_none(boschloo.statistic), number_or_none(boschloo.pvalue)],
    }


def main():
    rng = random.Random(SEED)
    cases = [ecdf_case(rng) for _ in range(ECDF_CASES)] + [lmoment_case(rng) for _ in range(LMOMENT_CASES)] + [table_case(rng) for _ in range(TABLE_CASES)]
    cases += fixed_lmoment_cases(rng)
    cases += [
        table_case_of([[1, 12], [9, 49987]], "greater", True),
        table_case_of([[12, 1], [49987, 9]], "less", True),
        table_case_of([[0, 3], [0, 4]], "two-sided", True),
        table_case_of([[1, 159999], [0, 160000]], "greater", True),
    ]
    OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
