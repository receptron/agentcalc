# /// script
# requires-python = ">=3.12"
# dependencies = ["scipy==1.18.1", "numpy==2.5.5"]
# ///
"""NNLS and LSQ.LINEAR against scipy.optimize.nnls and scipy.optimize.lsq_linear(method="bvls"): writes
tests/engine/fixtures/bounded-least-squares-reference.json.

Run: uv run tests/tools/generate_bounded_least_squares_reference.py

Each case is a formula with array arguments, scipy's residual norm ‖A·x − b‖ (nnls's rnorm; lsq_linear's cost is
half its square) and x. With A of full column rank the minimiser is unique and x is pinned; otherwise only the
residual is, since nnls and bvls may pick different minimisers of equal residual. Hand-written cases cover a wide A,
one variable, rank deficiency, one-sided and mixed bounds; generated ones draw A, b and the bounds at random.
"""

import json
from pathlib import Path

import numpy as np
from scipy.optimize import lsq_linear, nnls

SEED = 20261214
GENERATED = 60
MAX_ROWS = 8
MAX_COLUMNS = 5
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "bounded-least-squares-reference.json"

rng = np.random.default_rng(SEED)


def number(value):
    """A value as the formula writes it: integers, and some with one decimal."""
    value = float(value)
    return int(value) if value == int(value) else value


def literal(matrix):
    """An array literal: rows joined by ';', columns by ','."""
    rows = np.atleast_2d(matrix)
    return "{" + ";".join(",".join(repr(number(v)) for v in row) for row in rows) + "}"


def column(values):
    return "{" + ";".join(repr(number(v)) for v in values) + "}"


def bound_cell(value):
    return '"inf"' if value == np.inf else '"-inf"' if value == -np.inf else repr(number(value))


def bound_line(values):
    return "{" + ",".join(bound_cell(v) for v in values) + "}"


def full_rank(a):
    return int(np.linalg.matrix_rank(a)) == a.shape[1]


def nnls_case(label, a, b):
    x, rnorm = nnls(a, b)
    return {"label": label, "formula": f"=NNLS({literal(a)}, {column(b)})", "x": x.tolist(), "residual": float(rnorm), "unique": full_rank(a)}


def lsq_case(label, a, b, lower, upper):
    fit = lsq_linear(a, b, bounds=(lower, upper), method="bvls", tol=1e-15)
    residual = float(np.linalg.norm(a @ fit.x - b))
    formula = f"=LSQ.LINEAR({literal(a)}, {column(b)}, {bound_line(lower)}, {bound_line(upper)})"
    return {"label": label, "formula": formula, "x": fit.x.tolist(), "residual": residual, "unique": full_rank(a)}


def coefficients(shape):
    """Integers from −9 to 9, about a third with one decimal."""
    whole = rng.integers(-9, 10, size=shape).astype(float)
    return np.where(rng.random(shape) < 1 / 3, whole + rng.integers(1, 10, size=shape) / 10, whole)


def random_bounds(count):
    """Per variable: none, a lower bound, an upper bound, or both, from small integers."""
    lower, upper = [], []
    for _ in range(count):
        kind = rng.integers(4)
        low = float(rng.integers(-3, 2))
        lower.append(low if kind in (1, 3) else -np.inf)
        upper.append(low + float(rng.integers(1, 4)) if kind == 3 else float(rng.integers(-1, 4)) if kind == 2 else np.inf)
    return lower, upper


def hand_written():
    a = np.array([[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]])
    b = np.array([1.0, -1.0, 2.0])
    deficient = np.array([[1.0, 1.0], [1.0, 1.0], [2.0, 2.0]])
    return [
        nnls_case("scipy's doc shape", a, b),
        nnls_case("wide", np.array([[1.0, 2.0, 3.0]]), np.array([6.0])),
        nnls_case("rank deficient", deficient, np.array([1.0, 2.0, 3.0])),
        nnls_case("all positive already", np.array([[2.0, 0.0], [0.0, 3.0]]), np.array([4.0, 9.0])),
        lsq_case("unit box", a, b, [0.0, 0.0], [1.0, 1.0]),
        lsq_case("no bounds", a, b, [-np.inf, -np.inf], [np.inf, np.inf]),
        lsq_case("one variable", np.array([[2.0]]), np.array([3.0]), [0.0], [1.0]),
        lsq_case("rank deficient box", deficient, np.array([1.0, 2.0, 3.0]), [-1.0, -1.0], [1.0, 1.0]),
        lsq_case("upper only", a, np.array([10.0, 20.0, 30.0]), [-np.inf, -np.inf], [1.0, 2.0]),
    ]


def generated():
    cases = []
    for index in range(GENERATED):
        rows, columns = int(rng.integers(1, MAX_ROWS + 1)), int(rng.integers(1, MAX_COLUMNS + 1))
        a, b = coefficients((rows, columns)), coefficients(rows)
        if index % 2 == 0:
            cases.append(nnls_case(f"generated {index}", a, b))
        else:
            lower, upper = random_bounds(columns)
            cases.append(lsq_case(f"generated {index}", a, b, lower, upper))
    return cases


def main():
    cases = hand_written() + generated()
    OUT.write_text(json.dumps({"source": "scipy 1.18.1 optimize.nnls and optimize.lsq_linear(method='bvls'), numpy 2.5.5", "seed": SEED, "cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


main()
