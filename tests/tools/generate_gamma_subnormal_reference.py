"""Reference values for the regularized gamma tails Q(a, x) and P(a, x) across the subnormal range.

Writes tests/engine/fixtures/gamma-subnormal-reference.json: each tail from mpmath at DIGITS digits,
rounded once on the subnormal grid (to the nearest multiple of 2^-1074), for tails drawn log-uniformly
between half the smallest subnormal and the smallest normal number (x from the tail's leading term, so
the drawn tail is near its target; draws that land outside the range are dropped). A case is marked exact where the true
tail is further from a halfway point than EXACT_MARGIN of itself, so no error the engine is allowed can
round it the other way; the test holds those to the correctly rounded value and the rest to a tolerance.

Run with: uv run --with mpmath python3 tests/tools/generate_gamma_subnormal_reference.py
"""

import json
import math
import random
from pathlib import Path

import mpmath as mp

SEED = 115
DIGITS = 60
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "gamma-subnormal-reference.json"
# Tails above half the smallest subnormal and below the smallest normal number.
LOWEST_BITS = -1075
NORMAL_BITS = -1022
SUBNORMAL_BITS = 1074
# Ten times the relative tolerance the test allows.
EXACT_MARGIN = 1e-11
UPPER_SHAPES = [0.5, 1, 1.5, 2, 3.5, 5, 10]
LOWER_SHAPES = [0.98, 1.01, 1.1, 1.5, 2, 3.5, 5, 10, 40]
DRAWS = 40
# The issue's case: exp(-745.13330078125) is just under half the smallest subnormal and rounds to 0.
ISSUE_CASES = [("upper", 1, 745.13330078125)]


def tail(kind, a, x):
    mp.mp.dps = DIGITS
    a, x = mp.mpf(a), mp.mpf(x)
    return mp.gammainc(a, x, mp.inf, regularized=True) if kind == "upper" else mp.gammainc(a, 0, x, regularized=True)


def first_guess(kind, a, log_tail):
    """Q(a, x) ~ x^(a-1) e^-x / Gamma(a) for a large x; P(a, x) ~ x^a / Gamma(a + 1) for a small x."""
    if kind == "upper":
        return -log_tail + (a - 1) * mp.log(-log_tail)
    return mp.exp((log_tail + mp.loggamma(a + 1)) / a)


def case(kind, a, x):
    units = tail(kind, a, x) * mp.mpf(2) ** SUBNORMAL_BITS
    to_halfway = abs(units - mp.floor(units) - mp.mpf(0.5))
    expected = math.ldexp(int(mp.nint(units)), -SUBNORMAL_BITS)
    return {"tail": kind, "a": a, "x": x, "expected": expected, "exact": bool(to_halfway > EXACT_MARGIN * units)}


def drawn_cases(rng, kind, shapes):
    low, high = float(mp.log(mp.mpf(2) ** LOWEST_BITS)), float(mp.log(mp.mpf(2) ** NORMAL_BITS))
    for a in shapes:
        for _ in range(DRAWS):
            x = float(first_guess(kind, a, rng.uniform(low, high)))
            if mp.mpf(2) ** LOWEST_BITS < tail(kind, a, x) < mp.mpf(2) ** NORMAL_BITS:
                yield case(kind, a, x)


def main():
    rng = random.Random(SEED)
    cases = [case(kind, a, x) for kind, a, x in ISSUE_CASES]
    cases += list(drawn_cases(rng, "upper", UPPER_SHAPES))
    cases += list(drawn_cases(rng, "lower", LOWER_SHAPES))
    OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")


if __name__ == "__main__":
    main()
