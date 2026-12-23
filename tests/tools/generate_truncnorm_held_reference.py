# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference fits of truncnorm with loc held at or past an end of the data, its cut at the smallest and largest value.

At 600 bits the loglik in log scale is Σ log φ((x − loc)/σ) − n·log σ − n·log(Φ(b) − Φ(a)), the mass taken as a
difference of tails on one side so a far cut keeps its digits, and its peak is found by golden section in log σ over
a bracket far wider than any fit here. A sample whose loglik only rises toward the uniform limit has no peak (null).
Python's float of an mpf rounds correctly, and every input is a double.

Writes tests/engine/fixtures/truncnorm-held-reference.json, which tests/engine/test_truncnormHeldFit.ts compares
heldTruncnormPeak and DIST.FIT against.
Regenerate with:  uv run --with mpmath==1.3.0 python -I tests/tools/generate_truncnorm_held_reference.py
and format the fixture with:  npx prettier --write tests/engine/fixtures/truncnorm-held-reference.json
"""

import json
import random
from pathlib import Path

import mpmath

SEED = 441
PRECISION_BITS = 600
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "truncnorm-held-reference.json"
GOLDEN_STEPS = 400
LOG_SCALE_BOUNDS = (-80, 120)
# A peak this near the bracket's top is the bracket's end, not a peak.
LOG_SCALE_EDGE = 115
RANDOM_SPREAD = 30
RANDOM_STEEP = 30
ISSUE = [0, 1, 1, 1.5, 1.5, 2, 2, 3]
# #441's sample at locs near, far and past where a double can hold the cut, at each of its ends and inside reach of
# the old climb; #485's sample whose reach was measured from the wrong end; samples crowded at the end facing loc, some
# so steeply that the density falls by far more than e^40 across the data.
EXAMPLES = [
    (ISSUE, 30.0),
    (ISSUE, 1e4),
    (ISSUE, 1e7),
    (ISSUE, 3e9 + 3),
    (ISSUE, 2e14),
    (ISSUE, -2e14),
    (ISSUE, 3.0),
    (ISSUE, 0.0),
    ([0, 0, 0.3, 1], -999999.5),
    ([0, 0.1, 0.2, 1], -13000000.0),
    ([0] + [0.498] * 5 + [1], -3049000000.0),
    ([0] + [5e-7] * 18 + [1], -4402000000.0),
    ([0, 0, 3, 3], 10.0),
    ([0] * 49 + [1], 0.0),
    ([0] * 499 + [1], -0.001),
    ([0] * 20 + [0.001] * 20 + [1], -1e-6),
    ([1] + [2] * 300, 2.5),
    # Peaks near the uniform limit: loc a hair past an end, and data whose mean square is the uniform's to a few units.
    ([0, 0, 1], -1e-14),
    ([0, 0, 1], -1e-16),
    ([0, 0, -1], 1e-14),
    ([0, 0, 0.5773502691896253, 1], 0.0),
    ([0, 0, -0.5773502691896253, -1], 0.0),
    # The same off 0, so that the distances from the end facing loc are not doubles.
    ([0.1, 0.1, 0.6773502691896253, 1.1], 0.1),
]
# Samples too long to list, as (value, count) runs: a crowd at the end facing loc and one value far out.
REPEATED = [([(0.0, 9999), (1.0, 1)], -100000.0), ([(0.0, 9999), (-1.0, 1)], 100000.0), ([(0.0, 99999), (1.0, 1)], -1e7)]


def log_mass(a, b):
    """log(Φ(b) − Φ(a)) from the tails on the side the cut lies, so a far cut keeps its digits."""
    root2 = mpmath.sqrt(2)
    if a >= 0:
        return mpmath.log((mpmath.erfc(a / root2) - mpmath.erfc(b / root2)) / 2)
    if b <= 0:
        return mpmath.log((mpmath.erfc(-b / root2) - mpmath.erfc(-a / root2)) / 2)
    return mpmath.log(1 - mpmath.erfc(-a / root2) / 2 - mpmath.erfc(b / root2) / 2)


def loglik(xs, loc, log_scale):
    scale = mpmath.e**log_scale
    a, b = (min(xs) - loc) / scale, (max(xs) - loc) / scale
    squares = sum(((x - loc) / scale) ** 2 for x in xs) / 2
    return -squares - len(xs) * (log_scale + mpmath.log(mpmath.sqrt(2 * mpmath.pi)) + log_mass(a, b))


def peak(values, loc, runs=None):
    xs, held = [mpmath.mpf(x) for x in values], mpmath.mpf(loc)
    ratio = (mpmath.sqrt(5) - 1) / 2
    low, high = (mpmath.mpf(bound) for bound in LOG_SCALE_BOUNDS)
    inner, outer = high - ratio * (high - low), low + ratio * (high - low)
    at_inner, at_outer = loglik(xs, held, inner), loglik(xs, held, outer)
    for _ in range(GOLDEN_STEPS):
        if at_inner > at_outer:
            high, outer, at_outer = outer, inner, at_inner
            inner = high - ratio * (high - low)
            at_inner = loglik(xs, held, inner)
        else:
            low, inner, at_inner = inner, outer, at_outer
            outer = low + ratio * (high - low)
            at_outer = loglik(xs, held, outer)
    middle = (low + high) / 2
    best = loglik(xs, held, middle)
    uniform = -len(xs) * mpmath.log(max(xs) - min(xs))
    if best <= uniform or middle > LOG_SCALE_EDGE:
        found = {"scale": None, "loglik": None}
    else:
        found = {"scale": float(mpmath.e**middle), "loglik": float(best)}
    listed = {"runs": [list(run) for run in runs]} if runs else {"values": values}
    return {**listed, "loc": loc, **found}


def spread_case(rng):
    """Values of a few shapes in units from a thousandth to a thousand, loc at or past an end by up to 1e15 ranges."""
    n = rng.randint(3, 9)
    shape = rng.random()
    if shape < 0.3:
        values = [round(rng.gauss(0, 1), 3) for _ in range(n)]
    elif shape < 0.6:
        values = [round(rng.expovariate(1), 3) for _ in range(n)]
    else:
        values = [round(rng.uniform(-1, 1) ** 3, 4) for _ in range(n)]
    unit = 10 ** rng.randint(-3, 3)
    values = [x * unit for x in values]
    least, most = min(values), max(values)
    if least == most:
        return None
    far = 10 ** rng.uniform(-4, 15) * (most - least)
    loc = most + far if rng.random() < 0.5 else least - far
    if rng.random() < 0.1:
        loc = most if rng.random() < 0.5 else least
    return values, loc


def steep_case(rng):
    """Values crowded at the end facing loc, with one value far out, loc just past that end."""
    n = rng.randint(3, 9)
    side = 1 if rng.random() < 0.5 else -1
    if rng.random() < 0.5:
        values = [side * round(-(rng.expovariate(1) ** 3), 4) for _ in range(n)] + [side * -5.0]
    else:
        values = [side * round(-rng.expovariate(20), 4) for _ in range(n)] + [side * -1.0]
    least, most = min(values), max(values)
    if least == most:
        return None
    far = 10 ** rng.uniform(-6, 3) * (most - least)
    return values, (most + far if side > 0 else least - far)


def main():
    mpmath.mp.prec = PRECISION_BITS
    rng = random.Random(SEED)
    drawn = [spread_case(rng) for _ in range(RANDOM_SPREAD)] + [steep_case(rng) for _ in range(RANDOM_STEEP)]
    cases = [peak([float(x) for x in values], float(loc)) for values, loc in EXAMPLES + [case for case in drawn if case]]
    cases += [peak([value for value, count in runs for _ in range(count)], loc, runs) for runs, loc in REPEATED]
    FIXTURE.write_text(json.dumps(cases, indent=1) + "\n")


if __name__ == "__main__":
    main()
