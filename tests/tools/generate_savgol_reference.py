# /// script
# requires-python = ">=3.12"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2"]
# ///
"""SAVGOL against scipy.signal.savgol_filter and CONVOLVE against numpy.convolve: writes
tests/engine/fixtures/savgol-reference.json.

Run: uv run tests/tools/generate_savgol_reference.py

scipy finds the Savitzky-Golay weights by least squares on powers of the unscaled positions, which
loses digits for a long window and a high order. Each SAVGOL case therefore also carries "exact":
the same filter in rational arithmetic (the least-squares weights solved exactly, the series
extended by numpy's pad in the matching mode, the "interp" ends from the exact fit to the first or
last window), rounded once. The script checks that scipy agrees with it to SCIPY_AGREEMENT, so both
describe one filter; the engine is held to "exact".
"""

import json
from fractions import Fraction
from math import factorial
from pathlib import Path

import numpy as np
from scipy.signal import savgol_filter

SEED = 20261211
CASES = 200
MODES = ["interp", "mirror", "nearest", "constant", "wrap"]
LARGEST_ORDER = 6
SCIPY_AGREEMENT = 1e-6
PAD_MODES = {"mirror": "reflect", "nearest": "edge", "constant": "constant", "wrap": "wrap"}
WEIGHTS_OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "savgol-weights.json"
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "savgol-reference.json"


def drawn_series(rng, n):
    kind = rng.choice(["wave", "integers", "walk"])
    if kind == "wave":
        t = np.arange(n)
        return kind, (np.sin(t / rng.uniform(1, 8)) * rng.uniform(1, 40) + rng.normal(0, rng.uniform(0.01, 4), n)).round(5)
    if kind == "integers":
        return kind, rng.integers(-5, 10, n).astype(float)
    return kind, np.cumsum(rng.normal(0, 1, n)).round(4)


def solve(matrix, target):
    """Gauss-Jordan elimination over fractions."""
    size = len(target)
    rows = [list(row) + [value] for row, value in zip(matrix, target)]
    for col in range(size):
        pivot = next(r for r in range(col, size) if rows[r][col] != 0)
        rows[col], rows[pivot] = rows[pivot], rows[col]
        rows[col] = [value / rows[col][col] for value in rows[col]]
        for r in range(size):
            if r != col and rows[r][col] != 0:
                rows[r] = [a - rows[r][col] * b for a, b in zip(rows[r], rows[col])]
    return [row[-1] for row in rows]


def exact_weights(window, order, deriv, delta, pos):
    """The minimum-norm least-squares weights A^T (A A^T)^-1 y, in fractions."""
    if deriv > order:
        return [Fraction(0)] * window
    positions = [Fraction(j) - pos for j in range(window)]
    powers = [[t**k for t in positions] for k in range(order + 1)]
    gram = [[sum(a * b for a, b in zip(row, other)) for other in powers] for row in powers]
    target = [Fraction(factorial(deriv)) / Fraction(delta) ** deriv if k == deriv else Fraction(0) for k in range(order + 1)]
    z = solve(gram, target)
    return [sum(z[k] * powers[k][j] for k in range(order + 1)) for j in range(window)]


def exact_savgol(x, window, order, deriv, delta, mode):
    n = len(x)
    half, rem = divmod(window, 2)
    centre = Fraction(half) if rem else Fraction(2 * half - 1, 2)
    weights = exact_weights(window, order, deriv, delta, centre)
    before = (window - 1) // 2
    padded = np.pad(x, window, mode=PAD_MODES.get(mode, "constant"))
    values = [Fraction(float(v)) for v in padded]
    out = [sum(w * values[window + i - before + j] for j, w in enumerate(weights)) for i in range(n)]
    if mode == "interp":
        edge = lambda start, pos: sum(w * Fraction(float(x[start + j])) for j, w in enumerate(exact_weights(window, order, deriv, delta, Fraction(pos))))
        out = [edge(0, i) if i < half else edge(n - window, i - n + window) if i >= n - half else value for i, value in enumerate(out)]
    return [float(value) for value in out]


def savgol_case(name, values, window, order, deriv=0, delta=1.0, mode="interp"):
    x = np.asarray(values, dtype=float)
    smooth = savgol_filter(x, window, order, deriv=deriv, delta=delta, mode=mode)
    exact = exact_savgol(x, window, order, deriv, delta, mode)
    scale = max(1.0, float(np.max(np.abs(exact))))
    assert np.max(np.abs(smooth - exact)) <= SCIPY_AGREEMENT * scale, (name, window, order, mode)
    return {"function": "SAVGOL", "shape": name, "values": x.tolist(), "window": window, "order": order, "deriv": deriv, "delta": delta, "mode": mode, "expected": smooth.tolist(), "exact": exact}


def convolve_case(name, a, v, mode):
    a, v = np.asarray(a, dtype=float), np.asarray(v, dtype=float)
    return {"function": "CONVOLVE", "shape": name, "a": a.tolist(), "v": v.tolist(), "mode": mode, "expected": np.convolve(a, v, mode).tolist()}


def drawn_savgol(rng):
    n = int(rng.integers(1, 90))
    kind, x = drawn_series(rng, n)
    window = int(rng.integers(1, n + 1))
    order = int(rng.integers(0, min(window - 1, LARGEST_ORDER) + 1))
    deriv = int(rng.integers(0, order + 2)) if rng.random() < 0.4 else 0
    delta = float(rng.choice([1.0, 0.5, 2.5, -1.0]))
    return savgol_case(kind, x, window, order, deriv, delta, str(rng.choice(MODES)))


def drawn_convolve(rng):
    a = rng.normal(0, 5, int(rng.integers(1, 40))).round(4)
    v = rng.normal(0, 2, int(rng.integers(1, 15))).round(4)
    if rng.random() < 0.3:
        a, v = v, a
    return convolve_case("normal", a, v, str(rng.choice(["full", "same", "valid"])))


ISSUE = [2, 4, 5, 4, 5, 7, 8, 9]
FIXED = [
    savgol_case("issue", ISSUE, 5, 2),
    *[savgol_case("issue", ISSUE, 5, 2, mode=mode) for mode in MODES[1:]],
    savgol_case("even_window", ISSUE, 4, 2),
    savgol_case("even_window", ISSUE, 6, 3, mode="mirror"),
    savgol_case("derivative", ISSUE, 5, 2, deriv=1, delta=0.5),
    savgol_case("derivative_past_order", ISSUE, 5, 1, deriv=2),
    savgol_case("whole_window", ISSUE, 8, 3),
    savgol_case("window_one", ISSUE, 1, 0),
    savgol_case("one_point", [7], 1, 0, mode="mirror"),
    savgol_case("two_points", [1, 5], 2, 1, mode="mirror"),
    savgol_case("large_window", list(np.sin(np.arange(60) / 7)), 51, 6),
    *[convolve_case("issue", [1, 2, 3], [0, 1, 0.5], mode) for mode in ["full", "same", "valid"]],
    *[convolve_case("longer_v", [1, 2], [3, 4, 5, 6], mode) for mode in ["full", "same", "valid"]],
    convolve_case("one_each", [3], [4], "same"),
    convolve_case("even_lengths", [1, 2, 3, 4], [1, -1], "same"),
]


# High orders over long windows, where powers of the positions lose every digit (scipy's own weights among
# them): (window, order, deriv, pos), the weights only, exact.
HARD_WEIGHTS = [
    *[(40, order, 0, pos) for order in (39, 38, 36, 33, 30, 25) for pos in (0, 7, 19.5, 39)],
    *[(40, 39, deriv, 3) for deriv in (1, 2, 5)],
    (31, 30, 0, 15),
    (51, 50, 1, 25),
    (60, 45, 2, 0),
    (25, 24, 3, 24),
]


def weights_case(window, order, deriv, pos):
    weights = exact_weights(window, order, deriv, 1.0, Fraction(pos))
    return {"window": window, "order": order, "deriv": deriv, "pos": pos, "weights": [float(w) for w in weights]}


def main():
    rng = np.random.default_rng(SEED)
    cases = [*FIXED, *[drawn_savgol(rng) for _ in range(CASES)], *[drawn_convolve(rng) for _ in range(CASES // 2)]]
    OUT.write_text(json.dumps({"scipy": "1.18.1", "numpy": "2.5.2", "seed": SEED, "cases": cases}) + "\n")
    WEIGHTS_OUT.write_text(json.dumps({"seed": SEED, "cases": [weights_case(*case) for case in HARD_WEIGHTS]}) + "\n")


if __name__ == "__main__":
    main()
