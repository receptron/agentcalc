# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "mpmath==1.3.0"]
# ///
"""Reference values for STRUVE, from scipy.special 1.18.1 (struve and modstruve).

Writes tests/engine/fixtures/struve-reference.json, which tests/engine/test_struve.ts compares the engine against.
Each case is STRUVE's arguments (order, x, kind) drawn over a seeded grid of its domain (|v| <= 250: whole and
half-integer orders, orders a hair from a half-integer, small and large orders; x from 1E-3 to 1E5, half of them near
|v|, where the power series and the asymptotic expansions hand over) and scipy's answer. Each answer is also worked
by mpmath at two precisions, which must agree; where scipy is further than ACCURATE from that value (on the case's
scale), the case keeps mpmath's value and says so ("source": "mpmath"). At v = -(n + 1/2) mpmath's struveh and
struvel can fail to converge; there the true value is (-1)^n J_(n+1/2)(x) or I_(n+1/2)(x) (DLMF 11.4.3, 11.4.4).
A point where mpmath has no value at all is left out.

A case's "scale" is what its error is measured against: the value itself, or for H at x >= OSCILLATING_FROM the
larger of it and the envelope sqrt(2/(pi x)) of the Bessel functions it oscillates with, so that near a zero of H
the error is measured against the size of its swing. Cases outside the domain, or past a double's range, expect
"#NUM!". Regenerate with:  uv run tests/tools/generate_struve_reference.py  (then `yarn format`).
"""

import json
import math
import random
from pathlib import Path

import mpmath
import numpy as np
from scipy import special

SEED = 83
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "struve-reference.json"
ACCURATE = 1e-15
DIGITS = 40
CHECK_DIGITS = 60
AGREEMENT = 1e-30
CASES = 260
MAX_ORDER = 250
OSCILLATING_FROM = 20
LARGEST = 1.7976931348623157e308

rng = random.Random(SEED)


def order():
    pick = rng.random()
    if pick < 0.15:
        return float(rng.randint(-MAX_ORDER, MAX_ORDER))
    if pick < 0.3:
        return rng.randint(-MAX_ORDER, MAX_ORDER - 1) + 0.5
    if pick < 0.4:
        return rng.randint(-MAX_ORDER, MAX_ORDER - 1) + 0.5 + rng.choice([-1, 1]) * 10 ** rng.uniform(-9, -3)
    if pick < 0.55:
        return round(rng.uniform(-3, 3), 4)
    return round(rng.uniform(-MAX_ORDER, MAX_ORDER), 4)


def point(v):
    if rng.random() < 0.5:
        return round(abs(v) * rng.uniform(0.7, 1.3) + rng.uniform(0, 3), 4)
    return round(10 ** rng.uniform(-3, 5), 4)


def mp_value(v, x, kind, digits):
    with mpmath.workdps(digits):
        v, x = mpmath.mpf(v), mpmath.mpf(x)
        half = v + mpmath.mpf(0.5)
        try:
            return mpmath.struveh(v, x) if kind == "H" else mpmath.struvel(v, x)
        except (mpmath.libmp.NoConvergence, ValueError):
            if not (half <= 0 and half == int(half)):
                return None
            n = int(-half)
            return (-1) ** n * mpmath.besselj(n + 0.5, x) if kind == "H" else mpmath.besseli(n + 0.5, x)


def true_value(v, x, kind):
    value, check = mp_value(v, x, kind, DIGITS), mp_value(v, x, kind, CHECK_DIGITS)
    if value is None or check is None:
        return None
    past_range = [mpmath.isinf(each) or abs(each) > LARGEST for each in (value, check)]
    if any(past_range):
        assert all(past_range), (v, x, kind)
        return math.inf
    assert abs(value - check) <= AGREEMENT * max(abs(check), mpmath.mpf(10) ** -300), (v, x, kind)
    return value


def scipy_value(v, x, kind):
    return float(special.struve(v, x) if kind == "H" else special.modstruve(v, x))


def scale_of(value, x, kind):
    if kind == "H" and x >= OSCILLATING_FROM:
        return max(abs(value), math.sqrt(2 / (math.pi * x)))
    return abs(value)


def case(v, x, kind):
    truth = true_value(v, x, kind)
    if truth is None:
        return None
    args = [v, x, kind]
    if truth == math.inf:
        return {"function": "STRUVE", "args": args, "expected": "#NUM!"}
    truth = float(truth)
    scipy = scipy_value(v, x, kind)
    scale = scale_of(truth, x, kind)
    entry = {"function": "STRUVE", "args": args, "expected": scipy}
    if not (abs(scipy - truth) <= ACCURATE * scale):
        entry.update(expected=truth, source="mpmath")
    if scale != abs(truth):
        entry["scale"] = scale
    return entry


def grid_cases():
    drawn = [(order(), kind) for kind in ("H", "L") for _ in range(CASES)]
    cases = [case(v, point(v), kind) for v, kind in drawn]
    return [each for each in cases if each is not None]


def reflected(entry):
    """The case at -x: at a whole v, f(-x) = (-1)^(v+1) f(x), so the value checked at x carries over."""
    v, x, kind = entry["args"]
    expected = entry["expected"]
    sign = (-1) ** (int(v) + 1)
    return {**entry, "args": [v, -x, kind], "expected": expected if isinstance(expected, str) else sign * expected}


def whole_order_negative_x():
    """At a whole v, the same cross-check against mpmath as the grid, at x, then reflected to -x."""
    points = [(float(rng.randint(-20, 20)), round(10 ** rng.uniform(-2, 2), 4)) for _ in range(20)]
    cases = [case(v, x, kind) for v, x in points for kind in ("H", "L")]
    return [reflected(each) for each in cases if each is not None]


def main():
    cases = grid_cases() + whole_order_negative_x()
    lines = ",\n".join(f"  {json.dumps(each)}" for each in cases)
    OUT.write_text(f'{{"scipy": "1.18.1", "mpmath": "1.3.0", "seed": {SEED}, "cases": [\n{lines}\n]}}\n')


with np.errstate(all="ignore"):
    main()
