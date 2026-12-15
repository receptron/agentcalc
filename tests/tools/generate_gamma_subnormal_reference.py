"""Reference values for the regularized upper gamma tail across the subnormal range.

Writes tests/engine/fixtures/gamma-subnormal-reference.json: Q(a, x) from mpmath at DIGITS
digits, rounded once to the nearest double (Python's float of an mpf), for tails drawn log-uniformly
between half the smallest subnormal and the smallest normal number. The test holds the engine to a
relative tolerance, which deep in the range is below one unit, so there the answer must be the correctly
rounded value and a tail rounded twice (to a subnormal, then scaled) shows.

Run with: uv run --with mpmath python3 tests/tools/generate_gamma_subnormal_reference.py
"""

import json
import random
from pathlib import Path

import mpmath as mp

SEED = 115
DIGITS = 60
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "gamma-subnormal-reference.json"
# Tails above half the smallest subnormal and below the smallest normal number.
LOWEST_BITS = -1075
NORMAL_BITS = -1022
UPPER_SHAPES = [0.5, 1, 1.5, 2, 3.5, 5, 10]
UPPER_DRAWS = 40
# The issue's case: exp(-745.13330078125) is just under half the smallest subnormal and rounds to 0.
ISSUE_CASES = [(1, 745.13330078125)]


def tail(a, x):
    mp.mp.dps = DIGITS
    return mp.gammainc(mp.mpf(a), mp.mpf(x), mp.inf, regularized=True)


def subnormal(value):
    return mp.mpf(2) ** LOWEST_BITS < value < mp.mpf(2) ** NORMAL_BITS


def x_for(a, log_tail):
    """The x where log Q(a, x) is log_tail, by Newton from the tail's leading term."""
    mp.mp.dps = DIGITS
    guess = -log_tail + (a - 1) * mp.log(-log_tail)
    return float(mp.findroot(lambda x: mp.log(tail(a, x)) - log_tail, guess))


def upper_cases(rng):
    low, high = float(mp.log(mp.mpf(2) ** LOWEST_BITS)), float(mp.log(mp.mpf(2) ** NORMAL_BITS))
    for a in UPPER_SHAPES:
        for _ in range(UPPER_DRAWS):
            x = x_for(a, rng.uniform(low, high))
            value = tail(a, x)
            if subnormal(value):
                yield {"a": a, "x": x, "expected": float(value)}


def main():
    rng = random.Random(SEED)
    cases = [{"a": a, "x": x, "expected": float(tail(a, x))} for a, x in ISSUE_CASES]
    cases += list(upper_cases(rng))
    OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")


if __name__ == "__main__":
    main()
