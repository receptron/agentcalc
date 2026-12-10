# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference values for SPLINE and INTERP on known points far from 1.

Writes tests/engine/fixtures/spline-scale-reference.json, which tests/engine/test_splineScaleReference.ts
compares the engine against. Each case is known x, known y and the x asked, all doubles: the issue's
points, and ordinary points with x, y or both shifted by powers of two near the largest and smallest
numbers (y on both sides of 0 near the largest number too).

"expected" is the exact answer for those doubles, worked in rational arithmetic and rounded once, or
"#NUM!" where it is past the largest number. The spline is scipy's CubicSpline as a mathematical object:
the slopes at the knots solve scipy's tridiagonal system ("not-a-knot", its default, or "natural"),
exactly; two points are the line, three under not-a-knot the parabola, as in scipy.
"scipy" is what scipy (numpy.interp for INTERP) answers on the points as written, for comparison only:
it overflows to inf or nan, raises ("error"), or loses the cubic term to underflow.
"scipyShifted" is scipy on the points shifted exactly near 1 and the answer shifted back; it is checked
here to agree with "expected" within the tolerance.

The tolerance is TOLERANCE times the larger of the largest |known y| and |expected| (an interpolant's
rounding follows the size of its data, and far outside the knots the size of the cubic), at least SUBNORMAL_FLOOR.

Regenerate with:  uv run tests/tools/generate_spline_scale_reference.py && yarn format
"""

import json
import math
import random
import sys
import warnings
from fractions import Fraction
from pathlib import Path

import numpy as np
import scipy
from scipy.interpolate import CubicSpline
from scipy.linalg import LinAlgWarning

SEED = 1370
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "spline-scale-reference.json"
CASES_PER_KIND = 10
TOLERANCE = 1e-12
# A few units of the smallest number: an answer rounded to a subnormal keeps only this absolute accuracy.
SUBNORMAL_FLOOR = math.ldexp(1, -1070)
NUM = "#NUM!"
FUNCTIONS = [("SPLINE", None), ("SPLINE", "not-a-knot"), ("SPLINE", "natural"), ("INTERP", None)]
# (x exponent range, y exponent range): the shifts of each kind.
KINDS = {
    "x huge": ((990, 1010), (0, 0)),
    "x tiny": ((-1010, -990), (0, 0)),
    "y huge": ((0, 0), (1005, 1015)),
    "y tiny": ((0, 0), (-1010, -990)),
    "y subnormal": ((0, 0), (-1070, -1040)),
    "x huge, y tiny": ((990, 1010), (-1010, -990)),
    "x tiny, y huge": ((-1010, -990), (1005, 1015)),
    "both huge": ((990, 1010), (1005, 1015)),
}
ISSUE = [
    ([1e300, 2e300, 3e300, 4e300, 5e300], [1, 4, 9, 16, 25], [2.5e300]),
    ([1, 2, 3, 4, 5], [1e307, 4e307, 9e307, 16e307, 2.5e307], [2.5]),
    ([1e-300, 2e-300, 3e-300, 4e-300, 5e-300], [1, 4, 9, 16, 25], [2.5e-300]),
    ([1, 2, 3, 4, 5], [1, 4, 9, 16, 25], [2.5]),
]

# Known y spanning past the range of a number (a subnormal beside values far above 1), so y cannot be
# shifted exactly, beside x at these exponents: x is shifted on its own.
SPANNING_Y_KINDS = {
    "y past the range, x huge": (990, 1010),
    "y past the range, x tiny": (-1010, -990),
    "y past the range, x ordinary": (0, 0),
}
SPANNING_Y_ISSUE = [
    ([-1.0, -0.5, -0.25], [0.0, 1e300, 5e-324], 1.0, 1023),
    ([-1.0, -0.9, -0.8], [1.0, 2.0, 5e-324], -0.85, 1024),
    ([-1.0, -0.9, -0.8], [1.0, 2.0, 5e-324], 0.0, 1024),
]

rng = random.Random(SEED)


def exact_solve(matrix, rhs):
    """Gaussian elimination in rationals (the systems here are never singular)."""
    n = len(rhs)
    work = [row[:] + [value] for row, value in zip(matrix, rhs)]
    for k in range(n):
        pivot = next(r for r in range(k, n) if work[r][k] != 0)
        work[k], work[pivot] = work[pivot], work[k]
        for r in range(n):
            if r != k and work[r][k] != 0:
                factor = work[r][k] / work[k][k]
                work[r] = [a - factor * b for a, b in zip(work[r], work[k])]
    return [work[i][n] / work[i][i] for i in range(n)]


def boundary_rows(dx, slope, boundary, n):
    """scipy's first and last rows (each a dict of column -> coefficient, and a right side)."""
    if boundary == "natural":
        return ({0: 2 * dx[0], 1: dx[0]}, 3 * dx[0] * slope[0]), ({n - 2: dx[-1], n - 1: 2 * dx[-1]}, 3 * dx[-1] * slope[-1])
    span, end_span = dx[0] + dx[1], dx[-1] + dx[-2]
    start = ({0: dx[1], 1: span}, ((dx[0] + 2 * span) * dx[1] * slope[0] + dx[0] ** 2 * slope[1]) / span)
    end = ({n - 2: end_span, n - 1: dx[-2]}, (dx[-1] ** 2 * slope[-2] + (2 * end_span + dx[-1]) * dx[-2] * slope[-1]) / end_span)
    return start, end


def knot_slopes(xs, ys, boundary):
    n = len(xs)
    dx = [b - a for a, b in zip(xs, xs[1:])]
    slope = [(b - a) / w for a, b, w in zip(ys, ys[1:], dx)]
    if n == 2:
        return [slope[0], slope[0]]
    if n == 3 and boundary == "not-a-knot":
        # The parabola through the three points: its slopes at the ends and the middle.
        curve = (slope[1] - slope[0]) / (dx[0] + dx[1])
        return [slope[0] - curve * dx[0], slope[0] + curve * dx[0], slope[1] + curve * dx[1]]
    rows = [boundary_rows(dx, slope, boundary, n)[0]]
    rows += [({i - 1: dx[i], i: 2 * (dx[i - 1] + dx[i]), i + 1: dx[i - 1]}, 3 * (dx[i] * slope[i - 1] + dx[i - 1] * slope[i])) for i in range(1, n - 1)]
    rows.append(boundary_rows(dx, slope, boundary, n)[1])
    matrix = [[row.get(j, Fraction(0)) for j in range(n)] for row, _ in rows]
    return exact_solve(matrix, [value for _, value in rows])


def piece(xs, x):
    """The piece holding x: the first before the knots, the last from the last knot on."""
    return max(0, min(len(xs) - 2, sum(1 for known in xs[1:-1] if known <= x)))


def exact_spline(xs, ys, x, boundary):
    xs, ys, x = [Fraction(v) for v in xs], [Fraction(v) for v in ys], Fraction(x)
    knots = knot_slopes(xs, ys, boundary)
    i = piece(xs, x)
    width, t = xs[i + 1] - xs[i], x - xs[i]
    slope = (ys[i + 1] - ys[i]) / width
    bend = (knots[i] + knots[i + 1] - 2 * slope) / width
    return ys[i] + t * (knots[i] + t * ((slope - knots[i]) / width - bend + t * bend / width))


def exact_interp(xs, ys, x):
    if x <= xs[0]:
        return Fraction(ys[0])
    if x >= xs[-1]:
        return Fraction(ys[-1])
    xs, ys, x = [Fraction(v) for v in xs], [Fraction(v) for v in ys], Fraction(x)
    i = piece(xs, x)
    return ys[i] + (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) * (x - xs[i])


def rounded(value):
    try:
        return float(value)
    except OverflowError:
        return NUM


def scipy_answer(name, boundary, xs, ys, x):
    try:
        with np.errstate(all="ignore"), warnings.catch_warnings():
            warnings.simplefilter("ignore", LinAlgWarning)
            if name == "INTERP":
                value = float(np.interp(x, xs, ys))
            else:
                value = float(CubicSpline(xs, ys, bc_type=boundary or "not-a-knot")(x))
    except ValueError:
        return "error"
    return value if math.isfinite(value) else str(value)


def exponent_near_one(values):
    largest = max(abs(v) for v in values)
    return math.frexp(largest)[1] - 1 if largest else 0


def scipy_shifted(name, boundary, xs, ys, x):
    a, b = exponent_near_one(xs), exponent_near_one(ys)
    shifted = scipy_answer(name, boundary, [math.ldexp(v, -a) for v in xs], [math.ldexp(v, -b) for v in ys], math.ldexp(x, -a))
    if not isinstance(shifted, float):
        return shifted
    try:
        return math.ldexp(shifted, b)
    except OverflowError:
        return NUM


def add_case(label, name, boundary, xs, ys, x):
    exact = exact_interp(xs, ys, x) if name == "INTERP" else exact_spline(xs, ys, x, boundary or "not-a-knot")
    expected = rounded(exact)
    size = max(abs(v) for v in ys + ([] if expected == NUM else [expected]))
    tolerance = max(TOLERANCE * size, SUBNORMAL_FLOOR)
    shifted = scipy_shifted(name, boundary, xs, ys, x)
    if expected != NUM:
        assert isinstance(shifted, float) and abs(shifted - expected) <= tolerance, (label, xs, ys, x, shifted, expected)
    case = {"function": name, "label": label, "knownX": xs, "knownY": ys, "x": x, "expected": expected, "tolerance": tolerance}
    case |= {"scipy": scipy_answer(name, boundary, xs, ys, x), "scipyShifted": shifted}
    cases.append(case if boundary is None else {**case, "boundary": boundary})


def ordinary_points():
    n = rng.randint(2, 8)
    xs = [round(rng.uniform(-20, 20), 2)]
    for _ in range(n - 1):
        xs.append(round(xs[-1] + rng.uniform(0.1, 5), 3))
    ys = [rng.choice([rng.randint(-9, 9), round(rng.uniform(-50, 50), 3)]) for _ in xs]
    return xs, ys


def asked(xs):
    span = xs[-1] - xs[0]
    return [rng.uniform(xs[0], xs[-1]), xs[0] - rng.uniform(0, span), xs[-1] + rng.uniform(0, span), rng.choice(xs)]


def generated_case(label, x_range, y_range):
    xs, ys = ordinary_points()
    a, b = rng.randint(*x_range), rng.randint(*y_range)
    shifted_xs, shifted_ys = [math.ldexp(v, a) for v in xs], [math.ldexp(v, b) for v in ys]
    name, boundary = rng.choice(FUNCTIONS)
    add_case(label, name, boundary, shifted_xs, shifted_ys, math.ldexp(rng.choice(asked(xs)), a))


def opposite_signs_case():
    """y on both sides of 0 near the largest number, so even a difference of two y passes it."""
    xs, _ = ordinary_points()
    ys = [math.ldexp(rng.choice([-1, 1]) * rng.uniform(1, 1.9), 1023) for _ in xs]
    name, boundary = rng.choice(FUNCTIONS)
    add_case("y both signs near the largest", name, boundary, xs, ys, rng.choice(asked(xs)))


def spanning_y_case(label, x_range):
    """Ordinary points shifted in x, one y a subnormal and the others far above 1."""
    xs, ys = ordinary_points()
    a, b = rng.randint(*x_range), rng.randint(20, 1000)
    big = [math.ldexp(v, b) for v in ys]
    big[rng.randrange(len(big))] = math.ldexp(rng.uniform(1, 2), rng.randint(-1074, -1023))
    name, boundary = rng.choice(FUNCTIONS)
    add_case(label, name, boundary, [math.ldexp(v, a) for v in xs], big, math.ldexp(rng.choice(asked(xs)), a))


def spanning_y_issue_cases():
    """The issue's points: x scaled near the largest number (by 2^exponent, MAX_VALUE·u for 1024), y spanning past the range."""
    for xs, ys, x, exponent in SPANNING_Y_ISSUE:
        scale = (lambda v: v * sys.float_info.max) if exponent == 1024 else (lambda v: math.ldexp(v, exponent))
        for boundary in ["not-a-knot", "natural"]:
            add_case("y past the range, issue", "SPLINE", boundary, [scale(v) for v in xs], ys, scale(x))


cases = []


def main():
    for xs, ys, xs_asked in ISSUE:
        for x in xs_asked:
            add_case("issue", "SPLINE", None, [float(v) for v in xs], [float(v) for v in ys], float(x))
    for label, (x_range, y_range) in KINDS.items():
        for _ in range(CASES_PER_KIND):
            generated_case(label, x_range, y_range)
    for _ in range(CASES_PER_KIND):
        opposite_signs_case()
    spanning_y_issue_cases()
    for label, x_range in SPANNING_Y_KINDS.items():
        for _ in range(CASES_PER_KIND):
            spanning_y_case(label, x_range)
    versions = {"numpy": np.__version__, "scipy": scipy.__version__}
    OUT.write_text(json.dumps({"seed": SEED, **versions, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
