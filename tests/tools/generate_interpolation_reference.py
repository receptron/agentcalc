# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference values for INTERP and SPLINE, from numpy and scipy themselves: numpy.interp(x, xp, fp)
and scipy.interpolate.CubicSpline(xp, fp, bc_type)(x) over known points drawn from a fixed seed,
strictly rising x unevenly spaced, asked at x inside, outside and on the known points. SPLINE's
boundary is left out (scipy's default, not-a-knot), or given as "not-a-knot" or "natural".

Writes tests/engine/fixtures/interpolation-reference.json, which
tests/engine/test_interpolationReference.ts compares the engine against at a relative error of 1e-9.
Regenerate with:  uv run tests/tools/generate_interpolation_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import random
from pathlib import Path

import numpy as np
import scipy
from scipy.interpolate import CubicSpline

SEED = 20261209
CASES = 150
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "interpolation-reference.json"
BOUNDARIES = [None, "not-a-knot", "natural"]


def number(rng):
    if rng.random() < 0.5:
        return rng.randint(-9, 9)
    return round(rng.uniform(-50, 50), rng.randint(0, 3))


def rising(rng, length):
    start = round(rng.uniform(-20, 20), rng.randint(0, 2))
    steps = [round(rng.uniform(0.1, 5), rng.randint(1, 3)) for _ in range(length - 1)]
    return [float(value) for value in np.round(start + np.concatenate(([0.0], np.cumsum(steps))), 6)]


def asked(rng, known_x):
    low, high = known_x[0], known_x[-1]
    span = max(high - low, 1)
    inside = [round(rng.uniform(low, high), 3) for _ in range(rng.randint(1, 5))]
    outside = [round(low - rng.uniform(0, span), 3), round(high + rng.uniform(0, span), 3)]
    on_knots = rng.sample(known_x, min(2, len(known_x)))
    return inside + rng.sample(outside, rng.randint(0, 2)) + on_knots


def interp_case(rng):
    known_x = rising(rng, rng.randint(1, 12))
    known_y = [number(rng) for _ in known_x]
    xs = asked(rng, known_x)
    expected = np.interp(xs, known_x, known_y)
    return {"formula": "INTERP", "knownX": known_x, "knownY": known_y, "x": xs, "expected": [float(v) for v in expected]}


def spline_case(rng):
    known_x = rising(rng, rng.randint(2, 12))
    known_y = [number(rng) for _ in known_x]
    xs = asked(rng, known_x)
    boundary = rng.choice(BOUNDARIES)
    spline = CubicSpline(known_x, known_y, bc_type=boundary or "not-a-knot")
    case = {"formula": "SPLINE", "knownX": known_x, "knownY": known_y, "x": xs, "expected": [float(v) for v in spline(xs)]}
    return case if boundary is None else {**case, "boundary": boundary}


def main():
    rng = random.Random(SEED)
    cases = [each for _ in range(CASES) for each in (interp_case(rng), spline_case(rng))]
    versions = {"numpy": np.__version__, "scipy": scipy.__version__}
    OUT.write_text(json.dumps({"seed": SEED, **versions, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
