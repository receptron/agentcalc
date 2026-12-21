# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Run with uv run tests/tools/generate_matrix_schur_reference.py, then npx prettier --write on the fixture.

Record MSCHUR and MHESS formulas with scipy.linalg.schur and hessenberg(calc_q=True) answers. Each case also
records whether scipy's own answer survives perturbing the matrix at rounding level: where it does not, a sign
or the order of blocks is decided by rounding, and the test checks only what any Schur or Hessenberg form keeps.
"""

import json
from pathlib import Path

import numpy as np
import scipy
import scipy.linalg

SEED = 258
MAX_SIDE = 8
TRIALS = 8
LARGE_SIDES = (12, 20)
PERTURBATION = 1e-13
PERTURBATIONS = 4
# A perturbed answer further than this from scipy's own, relative to the matrix, is a different answer.
STABLE = 1e-7
OUTPUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "matrix-schur-reference.json"


def literal(a):
    return "{" + ";".join(",".join(map(repr, row)) for row in a.tolist()) + "}"


def schur(a):
    return scipy.linalg.schur(a)


def hessenberg(a):
    return scipy.linalg.hessenberg(a, calc_q=True)


def stable(rule, a, rng, first, second):
    scale = float(np.max(np.abs(a))) or 1.0
    for _ in range(PERTURBATIONS):
        other, rotation = rule(a * (1 + PERTURBATION * rng.standard_normal(a.shape)))
        if max(np.max(np.abs(other - first)) / scale, np.max(np.abs(rotation - second))) > STABLE:
            return False
    return True


def case(name, rule, a, rng):
    a = np.asarray(a, dtype=float)
    first, second = rule(a)
    return {
        "formula": f"={name}({literal(a)})",
        "first": first.tolist(),
        "second": second.tolist(),
        "stable": stable(rule, a, rng, first, second),
    }


def matrices(rng):
    for n in range(1, MAX_SIDE + 1):
        for _ in range(TRIALS):
            yield rng.normal(size=(n, n))
            yield rng.integers(-5, 6, (n, n))
            # Sparse integers: rows and columns that isolate eigenvalues, and exact zeros on the subdiagonal.
            yield rng.integers(-3, 4, (n, n)) * (rng.random((n, n)) < 0.4)
    for n in LARGE_SIDES:
        yield rng.normal(size=(n, n))
    yield np.triu(rng.integers(-5, 6, (5, 5)))
    yield np.tril(rng.integers(-5, 6, (5, 5)))
    yield np.diag([3.0, -1.0, 2.0])
    yield np.array([[0.0, -1.0], [1.0, 0.0]])
    yield np.array([[1.0, 2.0], [-3.0, 1.0]])
    yield np.array([[2.0, 1.0, 0.0], [0.0, 2.0, 1.0], [0.0, 0.0, 2.0]])
    yield np.array([[0.0, 1.0, 0.0], [0.0, 0.0, 1.0], [1.0, 0.0, 0.0]])
    # 2×2 blocks through each branch of lanv2: nearly equal real values split after equalizing the diagonal,
    # a tiny complex pair, and a real pair whose diagonal difference is -0 (LAPACK takes its sign as +).
    yield np.array([[1.0, 1e-20], [1.0, 1.0]])
    yield np.array([[1.0, -1e-20], [1.0, 1.0]])
    yield np.array([[-0.0, -1.25], [-0.17, 0.0]])
    # A complex pair whose subdiagonal entry is tiny beside the diagonal but not beside its partner: lahqr's second
    # test keeps the block, so the pair stays complex.
    yield np.array([[1.0, -1e16], [1e-16, 1.0]])
    yield np.array([[1.0, 0.0, -1e16], [0.0, 2.0, 0.0], [1e-16, 0.0, 1.0]])
    yield np.ones((4, 4))
    yield np.zeros((3, 3))
    yield np.array([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 10.0]])
    yield np.array([[1.0, 2.0, 3.0], [0.0, 5.0, 6.0], [-7.0, 8.0, 10.0]])
    # Outside gees's range, so it scales the matrix before the iteration and back after.
    yield rng.normal(size=(4, 4)) * 1e200
    yield rng.normal(size=(4, 4)) * 1e-200


def main():
    rng = np.random.default_rng(SEED)
    cases = []
    for a in matrices(rng):
        cases.append(case("MSCHUR", schur, a, rng))
        cases.append(case("MHESS", hessenberg, a, rng))
    fixture = {"seed": SEED, "numpy": np.__version__, "scipy": scipy.__version__, "cases": cases}
    OUTPUT.write_text(json.dumps(fixture, indent=2, allow_nan=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
