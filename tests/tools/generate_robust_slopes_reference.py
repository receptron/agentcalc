# /// script
# requires-python = ">=3.10"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2"]
# ///
"""Reference robust lines from scipy itself: scipy.stats.theilslopes(y, x, alpha=...) (slope,
intercept, low_slope, high_slope) and scipy.stats.siegelslopes(y, x, method=...) for both methods, over
points drawn from a fixed seed: lines with noise and outliers, whole-number x with ties, a constant y,
small and large magnitudes, two points, x too close together to divide by (an infinite slope, which
scipy's ranks leave out of their count), differences that overflow (a NaN slope, which scipy's medians
leave out), and every x equal; scipy's NaN and infinities are mapped to errors as `answered` says.

Writes tests/engine/fixtures/robust-slopes-reference.json, which
tests/engine/test_robustSlopesReference.ts compares the engine against.
Regenerate with:  uv run tests/tools/generate_robust_slopes_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
import random
from pathlib import Path

from scipy import stats

SEED = 20261212
CASES = 150
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "robust-slopes-reference.json"
SCALES = [1, 1, 1, 1e-6, 1e8]
SHAPES = ["line", "ties", "constant", "noise", "same_x"]


def drawn_points(rng):
    shape = rng.choice(SHAPES)
    n = rng.choice([2, 3, rng.randint(4, 15), rng.randint(15, 80)])
    scale = rng.choice(SCALES)
    slope, intercept = rng.uniform(-3, 3), rng.uniform(-10, 10)
    xs = [float(rng.randint(0, 6)) if shape in ("ties", "same_x") else rng.uniform(0, 20) for _ in range(n)]
    if shape == "same_x":
        xs = [xs[0]] * n
    ys = [4.0 if shape == "constant" else intercept + slope * x + rng.gauss(0, 1 if shape != "noise" else 20) for x in xs]
    ys = [y * (8 if rng.random() < 0.08 else 1) for y in ys]
    if shape == "ties":
        ys = [round(y) for y in ys]
    return shape, [x * scale for x in xs], [y * scale for y in ys]


def cell(value, nan):
    if math.isnan(value):
        return nan
    return float(value) if math.isfinite(value) else "#NUM!"


def answered(values, xs):
    """scipy's NaN is "#DIV/0!" with no two different x, else "#NUM!" for a slope or intercept and
    "#N/A" for a confidence limit; an infinity is "#NUM!"."""
    if len(set(xs)) < 2:
        return "#DIV/0!"
    return [cell(value, "#NUM!" if at < 2 else "#N/A") for at, value in enumerate(values)]


def case(rng, fixed=None):
    shape, xs, ys = fixed or drawn_points(rng)
    alpha = rng.choice([0.95, 0.95, 0.9, 0.99, 0.05, round(rng.uniform(0.01, 0.99), 3)])
    theil = stats.theilslopes(ys, xs, alpha=alpha)
    siegel = {method: answered(list(stats.siegelslopes(ys, xs, method=method)), xs) for method in ("hierarchical", "separate")}
    return {"shape": shape, "xs": xs, "ys": ys, "alpha": alpha, "theil": answered(list(theil), xs), "siegel": siegel}


FIXED = [
    ("issue", [float(x) for x in range(1, 11)], [2.1, 3.9, 6.2, 7.8, 10.1, 12.2, 13.8, 16.1, 40.0, 20.2]),
    ("two", [1.0, 2.0], [1.0, 2.0]),
    ("ties", [1.0, 1.0, 2.0, 2.0], [1.0, 2.0, 3.0, 4.0]),
    ("constant_tied", [1.0, 1.0, 2.0], [4.0, 4.0, 4.0]),
    ("infinite_slope", [0.0, 5e-324, 1.0, 2.0, 3.0], [1.0, 2.0, 3.0, 4.0, 9.0]),
    ("infinite_slope", [0.0, 5e-324, 1.0, 2.0, 3.0], [3.0, 2.0, 1.0, 0.0, 9.0]),
    ("infinite_slope", [0.0, 5e-324, 1.0], [1.0, 2.0, 3.0]),
    ("infinite_slope", [0.0, 1e-320, 1.0, 2.0], [1.0, 2.0, 3.0, 4.0]),
    ("overflowing", [0.0, 1.0, 1e308, -1e308], [0.0, 1.0, 1e308, -1e308]),
    ("overflowing", [0.0, 1.0, 2.0, 1e308, -1e308], [0.0, 1.0, 2.0, 1e308, -1e308]),
]


def main():
    rng = random.Random(SEED)
    cases = [case(rng, fixed) for fixed in FIXED] + [case(rng) for _ in range(CASES)]
    payload = {"seed": SEED, "scipy": __import__("scipy").__version__, "cases": cases}
    OUT.write_text(json.dumps(payload) + "\n")


if __name__ == "__main__":
    main()
