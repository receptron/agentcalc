# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Run with uv run tests/tools/generate_matrix_subspace_reference.py.

Record formulas and reference answers, including projectors for spaces whose
bases can rotate. Singular spectral condition numbers are tested in TypeScript.
"""

import json
from pathlib import Path

import numpy as np
import scipy
import scipy.linalg

SEED = 1744
MAX_SIDE = 6
SIGN_TIE = 1e-9
COND_LIMIT = 1e12
RCOND = 0.1
OUTPUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "matrix-subspace-reference.json"
SPECTRAL = (None, 2, -2)
INVERSE = (1, -1, "inf", "-inf", "fro", "nuc")
ORDERS = {"inf": np.inf, "-inf": -np.inf}


def literal(a):
    return "{" + ";".join(",".join(map(str, row)) for row in a.tolist()) + "}"


def formula(name, a, option):
    suffix = "" if option is None else "," + json.dumps(option)
    return f"={name}({literal(a)}{suffix})"


def matrices(rng):
    for m in range(1, MAX_SIDE + 1):
        for n in range(1, MAX_SIDE + 1):
            yield rng.integers(-5, 6, (m, n)), None
            yield rng.normal(size=(m, n)), RCOND
    for m, n, rank in [(4, 5, 1), (6, 3, 2), (5, 5, 2), (3, 6, 2)]:
        yield rng.integers(-5, 6, (m, rank)) @ rng.integers(-5, 6, (rank, n)), None
    yield np.zeros((2, 4)), None
    yield np.zeros((4, 2)), RCOND
    yield np.eye(MAX_SIDE), None
    yield np.diag([10, 1, 0]), RCOND
    # A resolved singular value rcond discards beside implicit zeros, and a spectrum that repeats only in part.
    yield np.array([[10, 0, 0, 0], [0, 0, 1, 0]]), 0.2
    yield np.diag([3, 2, 2]), None


def signed(basis):
    for column in basis.T:
        floor = np.max(np.abs(column)) * (1 - SIGN_TIE)
        if column[np.argmax(np.abs(column) >= floor)] < 0:
            column *= -1
    return basis


def basis_case(name, a, rcond):
    rule = scipy.linalg.null_space if name == "MNULL" else scipy.linalg.orth
    basis = signed(rule(a.astype(float), rcond=rcond))
    values = scipy.linalg.svdvals(a)
    return {
        "formula": formula(name, a, rcond),
        "expected": basis.tolist(),
        "projector": (basis @ basis.T).tolist(),
        "distinct": bool(np.all(-np.diff(values) > SIGN_TIE * values[0])),
    }


def condition_case(a, p):
    if p in SPECTRAL:
        assert np.linalg.cond(a) < COND_LIMIT
    if p in INVERSE and a.shape[0] != a.shape[1]:
        answer = "#VALUE!"
    else:
        result = np.linalg.cond(a, ORDERS.get(p, p))
        answer = float(result) if np.isfinite(result) else "#NUM!"
    return {"formula": formula("MCOND", a, p), "expected": answer}


def conditions(rng):
    for n in range(1, MAX_SIDE + 1):
        a = rng.normal(size=(n, n)) + MAX_SIDE * np.eye(n)
        for p in SPECTRAL + INVERSE:
            yield condition_case(a, p)
    for shape in [(2, 5), (5, 2), (1, 6), (6, 1)]:
        a = rng.normal(size=shape)
        for p in SPECTRAL:
            yield condition_case(a, p)
    for p in INVERSE:
        yield condition_case(np.diag([1, 0]), p)
        yield condition_case(np.ones((2, 3)), p)
    yield condition_case(np.eye(MAX_SIDE), None)
    yield condition_case(np.array([[-2]]), -2)


def main():
    rng = np.random.default_rng(SEED)
    cases = list(conditions(rng))
    for a, rcond in matrices(rng):
        b = rng.integers(-5, 6, size=tuple(rng.integers(1, MAX_SIDE + 1, size=2)))
        cases.append({"formula": f"=MKRON({literal(a)},{literal(b)})", "expected": np.kron(a, b).tolist()})
        for name in ("MNULL", "MORTH"):
            cases.append(basis_case(name, a, rcond))
    fixture = {"seed": SEED, "numpy": np.__version__, "scipy": scipy.__version__, "cases": cases}
    OUTPUT.write_text(json.dumps(fixture, indent=2, allow_nan=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
