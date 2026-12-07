# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference values of K_n(x) (mpmath.besselk at 50 digits) for BESSELK.

Writes tests/engine/fixtures/besselk-reference.json and besselk-scaled-reference.json, which
tests/engine/test_besselKReference.ts compares the engine against. The second holds e^x K0(x) and
e^x K1(x) from x = 2 up to the largest double, where K itself underflows. The x values are drawn
around the switch from K's series to its integral and across the large-x range, the orders are
those K0 and K1 climb to through the recurrence. The draw is seeded, so the values regenerate
exactly (run `yarn format` afterwards for the committed layout).
Regenerate with:  uv run tests/tools/generate_besselk_reference.py
"""

import json
import random
from pathlib import Path

from mpmath import mp, mpf, besselk, exp, sqrt, pi

mp.dps = 50

SEED = 909
ORDERS = [0, 1, 2, 3, 5, 10, 30, 100, 500]
CASES_PER_REGION = 60
# Doubles below this are subnormal; their relative error says nothing about the method.
SMALLEST_NORMAL = 2.2250738585072014e-308


def regions(rng):
    yield [rng.uniform(1.0, 3.0) for _ in range(CASES_PER_REGION)]
    yield [rng.uniform(2.0, 40.0) for _ in range(CASES_PER_REGION)]
    yield [10 ** rng.uniform(0.3, 2.84) for _ in range(CASES_PER_REGION)]


LARGEST_DOUBLE = 1.7976931348623157e308
SCALED_DECADES = 308
# Past this x, e^x K_n(x) is its asymptotic series: mpmath's besselk would need e^x itself.
SERIES_FROM = 1e6


def scaled_k(n, x):
    """e^x K_n(x); far out from Hankel's expansion, whose terms (4n²−1)(4n²−9)…/(k! (8x)^k) shrink fast."""
    x = mpf(x)
    if x < SERIES_FROM:
        return exp(x) * besselk(n, x)
    mu, term, total, k = 4 * n * n, mpf(1), mpf(1), 1
    while abs(term) > mpf(10) ** -40:
        term *= (mu - (2 * k - 1) ** 2) / (k * 8 * x)
        total += term
        k += 1
    return sqrt(pi / (2 * x)) * total


def scaled_cases(rng):
    xs = [2.0, 2.0000000001, LARGEST_DOUBLE] + [rng.uniform(2.0, 50.0) for _ in range(CASES_PER_REGION)]
    xs += [10 ** rng.uniform(0.3, SCALED_DECADES) for _ in range(CASES_PER_REGION)]
    return [{"x": x, "k0": mp.nstr(scaled_k(0, x), 25), "k1": mp.nstr(scaled_k(1, x), 25)} for x in xs]


def write(name, cases):
    path = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / name
    path.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {path}")


def main():
    rng = random.Random(SEED)
    cases = []
    for xs in regions(rng):
        for x in xs:
            n = rng.choice(ORDERS)
            value = besselk(n, mpf(x))
            if SMALLEST_NORMAL <= value < mpf("1.7976931348623157e308"):
                cases.append({"x": x, "n": n, "value": mp.nstr(value, 25)})
    write("besselk-reference.json", cases)
    write("besselk-scaled-reference.json", scaled_cases(rng))


main()
