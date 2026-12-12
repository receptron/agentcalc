# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference values for INTERP2, from scipy 1.18.1's scipy.interpolate.RegularGridInterpolator.

Writes tests/engine/fixtures/interp2-reference.json, which tests/engine/test_gridInterpolation.ts compares the
engine against. Each case is a formula over array constants (grid_x along the top, grid_y down the side,
grid_values a row per y), the answer scipy gives for each (x, y) pair (null where scipy raises for a point
out of bounds, which INTERP2 answers as #N/A), and the tolerance allowed, absolute and already scaled to
the case: rounding against the largest grid value, times the grid's size for the cubic splines.

Regenerate with:  uv run tests/tools/generate_interp2_reference.py
"""

import json
import random
from pathlib import Path

import numpy as np
import scipy
from scipy.interpolate import RegularGridInterpolator
from scipy.sparse.linalg import spsolve

SEED = 1604
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
EPS = np.finfo(float).eps
# Rounding allowed, as a multiple of ε times the case's scale.
ROUNDING = 64
METHODS = ["linear", "nearest", "cubic"]

rng = random.Random(SEED)
cases = []


def row(values):
    return "{" + ",".join(repr(float(v)) for v in values) + "}"


def table(values):
    return "{" + ";".join(",".join(repr(float(v)) for v in r) for r in values) + "}"


def answer(interpolator, x, y):
    try:
        return float(interpolator([[x, y]])[0])
    except ValueError:
        return None


def add(gx, gy, values, xs, ys, method, extrapolate=False):
    values = np.array(values, dtype=float)
    options = {"bounds_error": False, "fill_value": None} if extrapolate else {}
    # scipy's default solver for "cubic" is iterative (gcrotmk), accurate only to its tolerance; spsolve
    # solves the same not-a-knot system directly, so the reference is the spline itself.
    if method == "cubic":
        options["solver"] = spsolve
    # scipy indexes values by (x, y); the spreadsheet grid has a row per y.
    interpolator = RegularGridInterpolator((np.array(gx, dtype=float), np.array(gy, dtype=float)), values.T, method=method, **options)
    expected = [answer(interpolator, x, y) for x, y in zip(xs, ys)]
    scale = max(1.0, float(np.abs(values).max())) * (len(gx) * len(gy) if method == "cubic" else 1)
    flag = ",TRUE" if extrapolate else ""
    formula = f"=INTERP2({row(xs)},{row(ys)},{row(gx)},{row(gy)},{table(values)},\"{method}\"{flag})"
    cases.append({"formula": formula, "expected": expected, "tolerance": ROUNDING * EPS * scale * 16 if extrapolate else ROUNDING * EPS * scale})


def axis(n, low=-10.0, high=10.0):
    return sorted(rng.sample([round(low + (high - low) * i / (4 * n), 3) for i in range(4 * n + 1)], n))


def points(gx, gy, count, spill=0.0):
    width, height = gx[-1] - gx[0], gy[-1] - gy[0]
    xs = [round(rng.uniform(gx[0] - spill * width, gx[-1] + spill * width), 4) for _ in range(count)]
    ys = [round(rng.uniform(gy[0] - spill * height, gy[-1] + spill * height), 4) for _ in range(count)]
    return xs, ys


gx, gy = [0.0, 1.0, 2.0, 3.0], [0.0, 10.0, 20.0, 30.0]
values = [[x * x + y / 10 + x * y / 100 for x in gx] for y in gy]
for method in METHODS:
    # grid points, inner grid lines, halfway points, the corners and points just outside
    add(gx, gy, values, [0.0, 1.0, 1.5, 3.0, 2.0, 0.5, 3.5, -0.5], [0.0, 10.0, 15.0, 30.0, 25.0, 5.0, 15.0, 15.0], method)
    add(gx, gy, values, [3.5, -0.5, 1.5, 4.0], [15.0, 15.0, 35.0, -5.0], method, extrapolate=True)
add([0.0, 1.0], [0.0], [[1.0, 3.0]], [0.25, 0.5, 1.0], [0.0, 0.0, 0.0], "linear")
add([0.0, 1.0], [0.0], [[1.0, 3.0]], [0.25, 0.5, 1.0], [0.0, 0.0, 0.0], "nearest")
add([5.0], [1.0, 2.0, 4.0], [[1.0], [2.0], [8.0]], [5.0, 5.0, 5.0], [1.5, 3.0, 4.0], "linear")

for _ in range(12):
    for method in METHODS:
        gx, gy = axis(rng.randint(4, 7)), axis(rng.randint(4, 7))
        values = [[round(rng.uniform(-100, 100), 2) for _ in gx] for _ in gy]
        add(gx, gy, values, *points(gx, gy, 6), method)
        add(gx, gy, values, *points(gx, gy, 4, spill=0.25), method, extrapolate=True)

(FIXTURES / "interp2-reference.json").write_text(json.dumps({"seed": SEED, "scipy": scipy.__version__, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases")
