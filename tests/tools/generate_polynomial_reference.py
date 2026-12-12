# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2"]
# ///
"""Reference values for POLYFIT, POLYVAL, POLYROOTS, POLYDER and POLYINT, from numpy 2.5.2's
numpy.polynomial.polynomial polyfit, polyval, polyroots, polyder and polyint.

Writes tests/engine/fixtures/polynomial-reference.json, which tests/engine/test_polynomials.ts compares
the engine against. Each case is a formula over array constants (one row each), the answer numpy gives
as a list of [real, imaginary] pairs, and the tolerance allowed against it, absolute and already scaled
to the case:
- POLYVAL: rounding against the sum of |cᵢ·xⁱ|.
- POLYDER, POLYINT: rounding against the largest coefficient involved.
- POLYFIT: the fitted values at the points, rounded against the largest |y|, carry the comparison; the
  coefficients are compared too, against the conditioning of the scaled Vandermonde system.
- POLYROOTS: each simple root against its own condition number (|p(r)| moves by ε·Σ|cᵢ||r|ⁱ, the root by
  that over |p'(r)|).

Regenerate with:  uv run tests/tools/generate_polynomial_reference.py
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
from numpy.polynomial import polynomial as P

SEED = 1590
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
EPS = np.finfo(float).eps
# Rounding allowed, as a multiple of ε times the case's scale.
ROUNDING = 64

rng = random.Random(SEED)
cases = []


def row(values):
    return "{" + ",".join(repr(float(v)) for v in values) + "}"


def pairs(values):
    return [[float(np.real(v)), float(np.imag(v))] for v in values]


def add(formula, expected, tolerance, fitted=None):
    case = {"formula": formula, "expected": pairs(expected), "tolerance": float(tolerance)}
    if fitted is not None:
        case["fitted"] = fitted
    cases.append(case)


def values(n, low=-10, high=10):
    return [round(rng.uniform(low, high), 4) for _ in range(n)]


def add_polyval(c, x):
    scale = sum(abs(ci) * abs(x) ** i for i, ci in enumerate(c))
    add(f"=POLYVAL({repr(float(x))},{row(c)})", [P.polyval(x, c)], ROUNDING * EPS * max(scale, 1.0))


def add_coefficients(formula, answer):
    add(formula, answer, ROUNDING * EPS * max(1.0, float(np.max(np.abs(answer)))))


def add_polyder(c, m=None):
    answer = P.polyder(c, 1 if m is None else m)
    add_coefficients(f"=POLYDER({row(c)})" if m is None else f"=POLYDER({row(c)},{m})", answer)


def add_polyint(c, m=None, k=None):
    answer = P.polyint(c, 1 if m is None else m, [] if k is None else k)
    arguments = [row(c)] + ([] if m is None else [str(m)]) + ([] if k is None else [row(k)])
    add_coefficients(f"=POLYINT({','.join(arguments)})", answer)


def add_polyfit(x, y, degree, w=None):
    c = P.polyfit(x, y, degree, w=w)
    arguments = [row(x), row(y), str(degree)] + ([row(w)] if w is not None else [])
    van = P.polyvander(np.array(x), degree)
    lhs = van * (np.array(w)[:, None] if w is not None else 1.0)
    scaled = lhs / np.sqrt(np.square(lhs).sum(0))
    singular = np.linalg.svd(scaled, compute_uv=False)
    kept = singular[singular > len(x) * EPS * singular[0]]
    condition = float(kept[0] / kept[-1])
    fitted = {"x": [float(v) for v in x], "values": [float(v) for v in P.polyval(np.array(x), c)], "tolerance": float(ROUNDING * EPS * condition * max(1.0, float(np.max(np.abs(y)))))}
    tolerance = ROUNDING * EPS * condition * condition * max(1.0, float(np.max(np.abs(c))))
    add(f"=POLYFIT({','.join(arguments)})", c, tolerance, fitted)


def root_tolerance(c, roots):
    derivative = P.polyder(c)
    worst = 0.0
    for r in roots:
        size = sum(abs(ci) * abs(r) ** i for i, ci in enumerate(c))
        slope = abs(P.polyval(r, derivative))
        worst = max(worst, size / slope if slope > 0 else float("inf"))
    return ROUNDING * EPS * max(worst, 1.0)


def add_polyroots(c):
    roots = P.polyroots(c)
    add(f"=POLYROOTS({row(c)})", roots, root_tolerance(c, roots))


# The issue's forms: a quadratic with a complex pair, a cubic with a real root and a pair, a parabola fit.
add_polyroots([5.0, -4.0, 1.0])
add_polyroots([1.0, 0.0, 0.0, 1.0])
add_polyroots([6.0, -5.0, 1.0])
add_polyroots([-6.0, 11.0, -6.0, 1.0])
add_polyfit([1.0, 2.0, 3.0, 4.0], [1.0, 4.0, 9.0, 16.0], 2)
# A degree at or past the distinct x: numpy warns (RankWarning) and answers the minimum-norm fit.
with warnings.catch_warnings():
    warnings.simplefilter("ignore", np.exceptions.RankWarning)
    add_polyfit([1.0, 1.0, 2.0], [1.0, 2.0, 3.0], 2)
    add_polyfit([1.0, 2.0], [1.0, 3.0], 3)
    add_polyfit([5.0], [2.0], 2)
    add_polyfit([1.0, 1.0, 1.0], [1.0, 2.0, 3.0], 1)
add_polyval([1.0, 2.0, 3.0], 2.0)
add_polyder([1.0, 2.0, 0.0])
add_polyder([1.0, 2.0, 3.0], 5)
add_polyint([1.0, 2.0, 3.0])
add_polyint([1.0, 2.0, 3.0], 2, [5.0])
add_polyint([0.0], 2, [3.0, 4.0])

for degree in range(1, 13):
    c = values(degree + 1)
    if c[-1] == 0:
        c[-1] = 1.0
    add_polyroots(c)
    add_polyval(c, round(rng.uniform(-3, 3), 4))
    add_polyder(c)
    add_polyder(c, rng.randint(0, degree + 1))
    add_polyint(c, rng.randint(0, 3))
    add_polyint(c, 2, values(rng.randint(1, 2)))

# Roots placed apart: real, and complex pairs, built from their factors.
for count in range(2, 9):
    roots = []
    while len(roots) < count:
        if count - len(roots) >= 2 and rng.random() < 0.5:
            z = complex(round(rng.uniform(-5, 5), 3), round(rng.uniform(0.5, 5), 3))
            roots += [z, z.conjugate()]
        else:
            roots.append(round(rng.uniform(-5, 5), 3))
    add_polyroots([float(v) for v in np.real(P.polyfromroots(roots))])

for n in [2, 3, 5, 8, 13, 21, 40]:
    x = sorted(values(n, -5, 5))
    y = values(n, -50, 50)
    for degree in range(0, min(n, 6)):
        if degree < len(set(x)):
            add_polyfit(x, y, degree)
    weights = [round(rng.uniform(0.1, 3), 3) for _ in range(n)]
    add_polyfit(x, y, min(n - 1, 3), weights)

# Companion matrices whose QR iteration needs more steps than EISPACK's 30 between deflations.
add_polyroots([-1.15, -1.67, -1.32, 8.29, -0.53, -8.43, 7.77, -3.1, -7.53, 0.85, -6.86])
add_polyroots([8.97, 0.03, -9.26, 3.12, -6.82, -4.4, 7.86, 0.16, 8.87, 8.38])
add_polyroots([5.89, -3.41, -2.62, 2.9, -7.25, 8.26, -1.1, -8.58, 9.94, -2.68, 4.73])

FIXTURES.mkdir(parents=True, exist_ok=True)
(FIXTURES / "polynomial-reference.json").write_text(json.dumps({"seed": SEED, "numpy": np.__version__, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases")
