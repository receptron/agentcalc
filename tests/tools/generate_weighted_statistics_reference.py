# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "pandas", "statsmodels==0.15.0"]
# ///
"""Reference values for MEDIAN.WEIGHTED, PERCENTILE.WEIGHTED and STDEV.WEIGHTED, from statsmodels'
DescrStatsW (quantile and std with ddof).

Writes tests/engine/fixtures/weighted-statistics-reference.json, which
tests/engine/test_weightedStatistics.ts compares the engine against. Values go down column A and
weights down column B.

The engine follows DescrStatsW.quantile's documented definition (SAS's weighted percentile) where
its code departs from it: a pair of weight 0 is removed before calling statsmodels (its tie table
would keep the value), and every quantile is also worked out from the definition in exact
fractions and must agree, so no case rests on statsmodels' absolute 1e-10 boundary test.
Data are floats, since statsmodels truncates the average of two integer values.

Regenerate with:  python3 tests/tools/generate_weighted_statistics_reference.py
(or uv run tests/tools/generate_weighted_statistics_reference.py)
"""

import json
import random
from fractions import Fraction
from pathlib import Path

import numpy as np
from statsmodels.stats.weightstats import DescrStatsW

SEED = 1239
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
CASES_PER_SHAPE = 12
BOUNDARY_TOLERANCE = Fraction(1, 10**10)

rng = random.Random(SEED)
cases = []


def exact_quantile(values, weights, p):
    """The SAS weighted definition in exact fractions: weight-0 values left out, ties merged, and pW
    taken to land on a cumulative weight within BOUNDARY_TOLERANCE of the total (k is a float, so
    j / W written as one is not exactly j / W)."""
    merged = {}
    for value, weight in zip(values, weights):
        if weight > 0:
            merged[Fraction(value)] = merged.get(Fraction(value), 0) + Fraction(weight)
    ordered = sorted(merged.items())
    total = sum(weight for _, weight in ordered)
    target = Fraction(p) * total
    running = Fraction(0)
    for index, (value, weight) in enumerate(ordered):
        running += weight
        if abs(running - target) <= BOUNDARY_TOLERANCE * total and index + 1 < len(ordered):
            return float((value + ordered[index + 1][0]) / 2)
        if running >= target - BOUNDARY_TOLERANCE * total:
            return float(value)
    return float(ordered[-1][0])


def statsmodels_quantile(values, weights, p):
    kept = [(v, w) for v, w in zip(values, weights) if w > 0]
    data = np.array([v for v, _ in kept], dtype=float)
    weight = np.array([w for _, w in kept], dtype=float)
    return float(DescrStatsW(data, weight).quantile([p], return_pandas=False)[0])


def ranges(n):
    return f"A1:A{n},B1:B{n}"


def add(formula, values, weights, value):
    cases.append({"formula": formula, "columns": [values, weights], "value": repr(float(value))})


def add_quantiles(values, weights, points):
    n = len(values)
    for p in points:
        reference = statsmodels_quantile(values, weights, p)
        exact = exact_quantile(values, weights, p)
        assert reference == exact, (values, weights, p, reference, exact)
        if p == 0.5:
            add(f"=MEDIAN.WEIGHTED({ranges(n)})", values, weights, reference)
        add(f"=PERCENTILE.WEIGHTED({ranges(n)},{p!r})", values, weights, reference)


def add_stdevs(values, weights):
    n = len(values)
    data = np.array(values, dtype=float)
    weight = np.array(weights, dtype=float)
    add(f"=STDEV.WEIGHTED({ranges(n)})", values, weights, DescrStatsW(data, weight).std)
    for ddof in (0, 1):
        if weight.sum() > ddof:
            add(f"=STDEV.WEIGHTED({ranges(n)},{ddof})", values, weights, DescrStatsW(data, weight, ddof=ddof).std)


def boundary_point(weights):
    """A k whose pW lands on a cumulative weight, for weights written as whole numbers."""
    return rng.randint(0, sum(weights)) / sum(weights)


def tied_values(n):
    return [float(rng.randint(1, 6)) for _ in range(n)]


def spread_values(n):
    return [round(rng.uniform(-50, 150), 3) for _ in range(n)]


def counts(n):
    weights = [rng.randint(0, 5) for _ in range(n)]
    weights[0] = max(weights[0], 1)
    return weights


def shares(n):
    return [round(rng.uniform(0.1, 3), 1) for _ in range(n)]


def large(n):
    return [rng.randint(10, 1000) for _ in range(n)]


SHAPES = [(tied_values, counts), (spread_values, counts), (tied_values, shares), (spread_values, shares), (spread_values, large)]
FIXED_POINTS = [0.0, 0.1, 0.25, 0.5, 0.75, 0.9, 1.0]

# Examples by hand: equal weights (MEDIAN of an even count), a weight of 0, one value.
add_quantiles([1.0, 2.0, 3.0, 4.0], [1, 1, 1, 1], [0.5, 0.25])
add_quantiles([1.0, 2.0, 3.0], [1, 0, 1], [0.5])
add_quantiles([7.5], [2], [0.0, 0.5, 1.0])
add_stdevs([1.0, 2.0, 3.0, 4.0], [1, 1, 1, 1])
add_stdevs([2.0, 4.0, 4.0, 5.0], [3, 1, 2, 2])

for make_values, make_weights in SHAPES:
    for _ in range(CASES_PER_SHAPE):
        n = rng.randint(2, 12)
        values, weights = make_values(n), make_weights(n)
        integral = all(float(w).is_integer() for w in weights)
        points = FIXED_POINTS + ([boundary_point(weights)] if integral else [round(rng.random(), 3)])
        add_quantiles(values, weights, points)
        add_stdevs(values, weights)

FIXTURES.mkdir(parents=True, exist_ok=True)
(FIXTURES / "weighted-statistics-reference.json").write_text(json.dumps({"seed": SEED, "cases": cases}, indent=2) + "\n")
print(f"{len(cases)} cases")
