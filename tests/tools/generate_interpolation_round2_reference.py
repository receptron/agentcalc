# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "scikit-learn==1.10.0"]
# ///
"""Reference values for SPLINE's "pchip", "akima" and "makima", SMOOTHSPLINE, ISOTONIC, GRIDDATA and RBF,
from scipy and scikit-learn themselves, over data drawn from a fixed seed:

- PchipInterpolator(x, y)(xi) and Akima1DInterpolator(x, y, method=…)(xi), asked inside, outside and on
  the known points (Akima's NaN outside is written null);
- make_smoothing_spline(x, y, lam=…)(xi), lam given or chosen by GCV (the lam chosen and its GCV score
  are recorded);
- IsotonicRegression(increasing=…).fit_transform(x, y), with tied x;
- griddata(points, values, xi, method=…) for "linear", "nearest" and "cubic" (NaN written null), over
  points in general position (no four on a circle, none at one distance from an asked point);
- RBFInterpolator(points, values, kernel="thin_plate_spline", smoothing=…)(xi).

Writes tests/engine/fixtures/interpolation-round2-reference.json, which
tests/engine/test_interpolationRound2.ts compares the engine against.
Regenerate with:  uv run tests/tools/generate_interpolation_round2_reference.py && yarn format
"""

import json
import random
from pathlib import Path

import numpy as np
import scipy
import scipy.interpolate._bsplines as bsplines
import sklearn
from scipy.interpolate import Akima1DInterpolator, PchipInterpolator, RBFInterpolator, griddata, make_smoothing_spline
from sklearn.isotonic import IsotonicRegression

SEED = 20261212
CASES = 40
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "interpolation-round2-reference.json"


def listed(values):
    return [None if np.isnan(v) else float(v) for v in values]


def rising(rng, length):
    start = round(rng.uniform(-20, 20), 2)
    steps = [round(rng.uniform(0.1, 5), rng.randint(1, 3)) for _ in range(length - 1)]
    return [float(v) for v in np.round(start + np.concatenate(([0.0], np.cumsum(steps))), 6)]


def known_y(rng, xs, shape):
    if shape == "monotone":
        return [float(v) for v in np.round(np.cumsum([rng.uniform(0, 3) * (rng.random() < 0.8) for _ in xs]), 4)]
    if shape == "steps":
        return [float(rng.choice([0, 0, 1, 5])) for _ in xs]
    return [round(rng.uniform(-30, 30), rng.randint(0, 3)) for _ in xs]


def asked(rng, xs):
    span = xs[-1] - xs[0]
    inside = [round(rng.uniform(xs[0], xs[-1]), 3) for _ in range(rng.randint(2, 6))]
    outside = [round(xs[0] - rng.uniform(0.01, span / 2), 3), round(xs[-1] + rng.uniform(0.01, span / 2), 3)]
    return inside + outside + rng.sample(xs, min(3, len(xs)))


def local_case(rng):
    method = rng.choice(["pchip", "akima", "makima"])
    xs = rising(rng, rng.randint(2, 14))
    ys = known_y(rng, xs, rng.choice(["monotone", "steps", "noisy"]))
    xi = asked(rng, xs)
    curve = PchipInterpolator(xs, ys) if method == "pchip" else Akima1DInterpolator(xs, ys, method=method)
    return {"kind": "SPLINE", "method": method, "knownX": xs, "knownY": ys, "x": xi, "expected": listed(curve(xi))}


# make_smoothing_spline keeps the lam GCV chose to itself; this records what its minimize_scalar answered.
GCV_MINIMA = []
_minimize_scalar = bsplines.minimize_scalar


def recorded_minimize_scalar(*args, **kwargs):
    result = _minimize_scalar(*args, **kwargs)
    GCV_MINIMA.append({"gcvLam": float(result.x), "gcvScore": float(result.fun)})
    return result


bsplines.minimize_scalar = recorded_minimize_scalar


def smoothing_case(rng):
    xs = rising(rng, rng.randint(5, 30))
    ys = [round(np.sin(x / 3) * 10 + rng.gauss(0, 2), 3) for x in xs]
    lam = rng.choice([None, None, 0.0, round(rng.uniform(0.01, 20), 3)])
    GCV_MINIMA.clear()
    spline = make_smoothing_spline(np.array(xs), np.array(ys), lam=lam)
    xi = asked(rng, xs)
    case = {"kind": "SMOOTHSPLINE", "knownX": xs, "knownY": ys, "x": xi, "expected": listed(spline(xi))}
    return {**case, **GCV_MINIMA[0]} if lam is None else {**case, "lam": lam}


def isotonic_case(rng):
    n = rng.randint(1, 25)
    xs = [float(rng.randint(0, n)) for _ in range(n)]
    ys = [round(rng.uniform(-10, 10) + 0.5 * x, rng.randint(0, 2)) for x in xs]
    increasing = rng.choice([True, False])
    fitted = IsotonicRegression(increasing=increasing).fit_transform(xs, ys)
    return {"kind": "ISOTONIC", "knownX": xs, "knownY": ys, "increasing": increasing, "expected": listed(fitted)}


def scattered_points(rng, count):
    return [[round(rng.uniform(0, 10), 4), round(rng.uniform(0, 10), 4)] for _ in range(count)]


def surface(rng, points):
    a, b, c = rng.uniform(-2, 2), rng.uniform(-2, 2), rng.uniform(-1, 1)
    return [round(a * x + b * y + c * x * y + np.sin(x) * 3 + rng.gauss(0, 0.5), 4) for x, y in points]


def griddata_case(rng):
    method = rng.choice(["linear", "nearest", "cubic"])
    points = scattered_points(rng, rng.randint(3, 40))
    values = surface(rng, points)
    xi = scattered_points(rng, rng.randint(1, 12)) + [[-1.0, 5.0]]
    expected = griddata(np.array(points), np.array(values), np.array(xi), method=method)
    return {"kind": "GRIDDATA", "method": method, "points": points, "values": values, "xi": xi, "expected": listed(expected)}


def rbf_case(rng):
    points = scattered_points(rng, rng.randint(3, 30))
    values = surface(rng, points)
    smoothing = rng.choice([0.0, 0.0, round(rng.uniform(0.01, 5), 3)])
    xi = scattered_points(rng, rng.randint(1, 10)) + [[12.0, -3.0]]
    spline = RBFInterpolator(np.array(points), np.array(values), kernel="thin_plate_spline", smoothing=smoothing)
    return {"kind": "RBF", "smoothing": smoothing, "points": points, "values": values, "xi": xi, "expected": listed(spline(np.array(xi)))}


def main():
    rng = random.Random(SEED)
    makers = [local_case, smoothing_case, isotonic_case, griddata_case, rbf_case]
    cases = [make(rng) for _ in range(CASES) for make in makers]
    versions = {"numpy": np.__version__, "scipy": scipy.__version__, "scikit-learn": sklearn.__version__}
    OUT.write_text(json.dumps({"seed": SEED, **versions, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
