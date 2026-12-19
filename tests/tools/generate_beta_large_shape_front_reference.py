# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for I_x(a, b) with both shapes large, where the continued fraction's front
x^a (1 − x)^b / B(a, b) formed directly loses digits as its terms grow.

Writes tests/engine/fixtures/beta-large-shape-front-reference.json, which tests/engine/test_betaLargeShapeFront.ts
compares regularizedBetaFromLogs against. The shapes are integers, so I_x(A, B) = P(Binomial(A + B − 1, 1 − x) ≤ B − 1)
is a finite sum of positive terms, taken at 60 digits. 1 − x is placed as a multiple of the mean's, B / (A + B), on both
sides of it. The answer is taken at exactly the x and 1 − x the engine reads: the smaller of the two is e to the
logarithm the test passes, and the other is 1 minus it. Each sum gives a case for I_x(A, B) and, where its complement
keeps its digits, one for I_(1−x)(B, A). tests/engine/fixtures/beta-series-front-reference.json holds a seeded set of
cases the power series takes past the turning point, the same sums.
It also writes tests/engine/fixtures/beta-front-log-reference.json: ln(x^a (1 − x)^b / B(a, b)) itself at 60 digits, at
points near the mean and far on either side of it, so that both of the deviance form's branches are compared.
Regenerate with:  uv run tests/tools/generate_beta_large_shape_front_reference.py
"""

import json
import math
import random
from pathlib import Path

import mpmath

DIGITS = 60
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "beta-large-shape-front-reference.json"
SMALLER_SHAPES = [10, 37, 569, 5000, 100000]
LARGER_FACTORS = [1, 3, 1000, 1e8, 1e13]
# 1 − x as a multiple of the mean's B / (A + B).
MEAN_MULTIPLES = [0.001, 0.1, 0.7, 0.97, 1.0, 1.03, 1.3, 3.0]
HALF = 0.5
# Below this an answer formed as 1 − (a sum) keeps fewer digits than the test asks for.
SMALLEST_COMPLEMENT = mpmath.mpf(10) ** -40
SMALLEST_ANSWER = 1e-300
FRONT_FIXTURE = FIXTURE.with_name("beta-front-log-reference.json")
# The power series' region: past the turning point with A from 1e4 and (1 − x)(A + B) within its reach of 8.
SERIES_FIXTURE = FIXTURE.with_name("beta-series-front-reference.json")
SERIES_SEED = 200
SERIES_CASES = 60
SERIES_SECOND_SHAPES = (10, 16)
SERIES_FIRST_SHAPES = (1e4, 9e15)
SERIES_SPAN = (2.0, 8.0)
# (a, b, 1 − x as a multiple of the mean's b / (a + b)): at the mean, near it, and far below and above it.
FRONT_POINTS = [
    (10, 10, 1.0),
    (10, 10, 0.05),
    (10, 10, 1.9),
    (54, 30, 0.9),
    (1e16, 569, 1.03),
    (1e16, 569, 0.2),
    (1e16, 569, 5.0),
    (1e16, 569, 0.97),
    (1e5, 3e5, 0.999),
    (1e12, 37, 1e-3),
    (37, 1e12, 0.999999999),
    (1e300, 1e300, 0.5),
]


def binomial_lower(x, y, larger, smaller):
    """Σ_{j < smaller} C(n, j) y^j x^(n − j) with n = larger + smaller − 1, by the term ratio."""
    n = larger + smaller - 1
    # ln x from 1 − x: for a first shape near 1e300, x itself is 1 at these digits.
    term = mpmath.exp(n * mpmath.log1p(-y))
    total = term
    ratio = y / x
    for j in range(smaller - 1):
        term *= (n - j) / mpmath.mpf(j + 1) * ratio
        total += term
    return total


def logs_for(complement):
    """ln x and ln(1 − x) as a caller forms them, from whichever of x and 1 − x is the smaller."""
    if complement <= HALF:
        return math.log1p(-complement), math.log(complement)
    x = 1 - complement
    return math.log(x), math.log1p(-x)


def unit_point(log_x, log_complement):
    """x and 1 − x at 60 digits, from the logarithm of the smaller one, as the engine's exact λ does."""
    # Equal logarithms name no smaller side, and either side's exp would answer the two orientations differently.
    if log_complement == log_x:
        return mpmath.mpf(HALF), mpmath.mpf(HALF)
    if log_complement < log_x:
        y = mpmath.exp(mpmath.mpf(log_complement))
        return 1 - y, y
    x = mpmath.exp(mpmath.mpf(log_x))
    return x, 1 - x


def cases_for(smaller, factor, multiple):
    larger = int(smaller * factor)
    complement = multiple * smaller / (larger + smaller)
    if not 0 < complement < 1:
        return []
    log_x, log_complement = logs_for(complement)
    x, y = unit_point(log_x, log_complement)
    lower = binomial_lower(x, y, larger, smaller)
    found = []
    if lower > SMALLEST_ANSWER:
        found.append({"logX": log_x, "logComplement": log_complement, "a": larger, "b": smaller, "expected": float(lower)})
    upper = 1 - lower
    if upper > SMALLEST_COMPLEMENT and upper > SMALLEST_ANSWER:
        found.append({"logX": log_complement, "logComplement": log_x, "a": smaller, "b": larger, "expected": float(upper)})
    return found


def series_case(rng):
    smaller = rng.randint(*SERIES_SECOND_SHAPES)
    larger = int(math.exp(rng.uniform(math.log(SERIES_FIRST_SHAPES[0]), math.log(SERIES_FIRST_SHAPES[1]))))
    log_x, log_complement = logs_for(rng.uniform(*SERIES_SPAN) / (larger + smaller))
    x, y = unit_point(log_x, log_complement)
    return {"logX": log_x, "logComplement": log_complement, "a": larger, "b": smaller, "expected": float(binomial_lower(x, y, larger, smaller))}


def front_case(a, b, multiple):
    """ln(x^a (1 − x)^b / B(a, b)) at the x and 1 − x the engine reads."""
    complement = multiple * b / (a + b)
    log_x, log_complement = logs_for(complement)
    x, y = unit_point(log_x, log_complement)
    log_beta = mpmath.loggamma(a) + mpmath.loggamma(b) - mpmath.loggamma(mpmath.mpf(a) + b)
    log_front = a * mpmath.log(x) + b * mpmath.log(y) - log_beta
    return {"logX": log_x, "logComplement": log_complement, "a": a, "b": b, "logFront": float(log_front)}


def write(path, cases):
    path.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases}, indent=2) + "\n")
    print(f"{len(cases)} cases -> {path}")


def main():
    mpmath.mp.dps = DIGITS
    cases = [case for smaller in SMALLER_SHAPES for factor in LARGER_FACTORS for multiple in MEAN_MULTIPLES for case in cases_for(smaller, factor, multiple)]
    write(FIXTURE, cases)
    rng = random.Random(SERIES_SEED)
    write(SERIES_FIXTURE, [series_case(rng) for _ in range(SERIES_CASES)])
    write(FRONT_FIXTURE, [front_case(a, b, multiple) for a, b, multiple in FRONT_POINTS])


if __name__ == "__main__":
    main()
