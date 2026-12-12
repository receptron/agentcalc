# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference values for MEIG, MQR, MLU, MPINV, MLSTSQ, MPOWER and MEXP, from numpy 2.5.2's linalg.eig,
qr, pinv, lstsq and matrix_power and scipy 1.18.1's linalg.lu and expm.

Writes tests/engine/fixtures/matrix-decomposition-reference.json, which tests/engine/test_matrixDecompositions.ts
compares the engine against. Each case is a formula over an array constant, the answer as rows of
[real, imaginary] pairs (null where the engine pads with #N/A), and the tolerance allowed against each
cell, absolute and already scaled to the case:
- MEIG: numpy's values sorted by real part, then imaginary part, as MEIG sorts them; each vector turned
  so that its component of largest magnitude is real and positive, as MEIG turns it (numpy leaves the
  sign). Values against ε·‖A‖·cond(V), vectors that over the smallest gap between the values.
- MQR, MLU, MPINV, MLSTSQ: rounding against ‖A‖ and the condition number (squared for the SVD solves).
- MPOWER, MEXP: rounding against the largest entry of the answer, times the work done to reach it.

Regenerate with:  uv run tests/tools/generate_matrix_decomposition_reference.py
"""

import json
import random
from pathlib import Path

import numpy as np
import scipy
import scipy.linalg

SEED = 1593
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
EPS = np.finfo(float).eps
# Rounding allowed, as a multiple of ε times the case's scale.
ROUNDING = 64
# Components within this share of the largest magnitude tie for the phase rule, as MEIG decides.
PHASE_TIE = 1e-9

rng = random.Random(SEED)
cases = []


def literal(a):
    return "{" + ";".join(",".join(repr(float(v)) for v in row) for row in np.atleast_2d(a)) + "}"


def cell(v):
    return None if v is None else [float(np.real(v)), float(np.imag(v))]


def add(formula, rows, tolerance):
    cases.append({"formula": formula, "expected": [[cell(v) for v in row] for row in rows], "tolerance": float(tolerance)})


def stacked(*parts):
    width = max(p.shape[1] for p in parts)
    return [list(row) + [None] * (width - len(row)) for p in parts for row in p]


def matrix(rows, cols, low=-10, high=10):
    return np.array([[round(rng.uniform(low, high), 3) for _ in range(cols)] for _ in range(rows)])


def turned(v):
    magnitudes = np.abs(v)
    lead = v[int(np.argmax(magnitudes >= magnitudes.max() * (1 - PHASE_TIE)))]
    return v * (abs(lead) / lead) / np.linalg.norm(v)


def add_eig(a):
    values, vectors = np.linalg.eig(a)
    order = sorted(range(len(values)), key=lambda i: (values[i].real, values[i].imag))
    values = values[order]
    vectors = np.column_stack([turned(vectors[:, i]) for i in order])
    scale = np.linalg.norm(a, 2) * np.linalg.cond(vectors)
    gaps = [abs(x - y) for i, x in enumerate(values) for y in values[i + 1 :]]
    gap = min(gaps) if gaps else np.linalg.norm(a, 2) or 1.0
    add(f"=MEIG({literal(a)},\"values\")", [values], ROUNDING * EPS * max(scale, 1.0))
    add(f"=MEIG({literal(a)},\"vectors\")", vectors, ROUNDING * EPS * max(scale, 1.0) / gap)


def add_qr(a):
    q, r = np.linalg.qr(a)
    tolerance = ROUNDING * EPS * np.linalg.cond(a) * max(1.0, np.abs(a).max())
    add(f"=MQR({literal(a)})", stacked(q, r), tolerance)


def add_lu(a):
    p, l, u = scipy.linalg.lu(a)
    tolerance = ROUNDING * EPS * max(a.shape) * max(1.0, np.abs(u).max())
    add(f"=MLU({literal(a)})", stacked(p, l, u), tolerance)


def add_pinv(a, rcond=None):
    answer = np.linalg.pinv(a) if rcond is None else np.linalg.pinv(a, rcond=rcond)
    s = np.linalg.svd(a, compute_uv=False)
    kept = s[s > (1e-15 if rcond is None else rcond) * s[0]]
    tolerance = ROUNDING * EPS * (kept[0] / kept[-1]) ** 2 * max(1.0, np.abs(answer).max())
    extra = "" if rcond is None else f",{rcond!r}"
    add(f"=MPINV({literal(a)}{extra})", answer, tolerance)


def add_lstsq(a, b):
    x, _, rank, s = np.linalg.lstsq(a, b)
    kept = s[s > EPS * max(a.shape) * s[0]]
    tolerance = ROUNDING * EPS * (kept[0] / kept[-1]) ** 2 * max(1.0, np.abs(x).max(), np.abs(b).max())
    add(f"=MLSTSQ({literal(a)},{literal(b)})", stacked(np.atleast_2d(x.T).T, np.array([[rank]])), tolerance)


def add_power(a, n):
    answer = np.linalg.matrix_power(a, n)
    work = abs(n) * a.shape[0] * (np.linalg.cond(a) if n < 0 else 1.0)
    add(f"=MPOWER({literal(a)},{n})", answer, ROUNDING * EPS * work * max(1.0, np.abs(answer).max()))


def add_expm(a):
    answer = scipy.linalg.expm(a)
    work = a.shape[0] * max(1.0, np.abs(a).sum(axis=0).max())
    add(f"=MEXP({literal(a)})", answer, ROUNDING * EPS * work * max(1.0, np.abs(answer).max()))


add_eig(np.array([[0.0, 1.0], [-1.0, 0.0]]))
add_eig(np.array([[2.0, 0.0, 0.0], [0.0, 3.0, 4.0], [0.0, 4.0, 9.0]]))
add_eig(np.array([[0.5, 0.5, 0.0], [0.25, 0.5, 0.25], [0.0, 0.5, 0.5]]))
add_eig(np.array([[0.0, 1.5, 1.2], [0.6, 0.0, 0.0], [0.0, 0.8, 0.0]]))
add_qr(np.array([[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]]))
add_qr(np.array([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]]))
add_lu(np.array([[1.0, 2.0], [3.0, 4.0]]))
add_lu(np.array([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]]))
add_lu(np.array([[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]]))
add_pinv(np.array([[1.0, 2.0], [2.0, 4.0]]))
add_pinv(np.array([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]]), 1e-10)
add_lstsq(np.array([[1.0, 1.0], [1.0, 2.0], [1.0, 3.0]]), np.array([[1.0], [2.0], [2.0]]))
add_lstsq(np.array([[1.0, 2.0], [2.0, 4.0], [3.0, 6.0]]), np.array([[1.0, 0.0], [2.0, 1.0], [3.0, 5.0]]))
add_power(np.array([[1.0, 1.0], [1.0, 0.0]]), 10)
add_power(np.array([[1.0, 2.0], [3.0, 4.0]]), -3)
add_power(np.array([[1.0, 2.0], [3.0, 4.0]]), 0)
add_expm(np.array([[0.0, 1.0], [-1.0, 0.0]]))
add_expm(np.array([[-0.2, 0.2], [0.1, -0.1]]))
add_expm(np.array([[1e-3]]))

for size in range(1, 7):
    for _ in range(4):
        a = matrix(size, size)
        add_eig(a)
        add_expm(a / 4)
        add_power(np.round(a / 4), rng.randint(1, 6))
        add_power(a, -rng.randint(1, 3))
        add_lu(a)
for rows, cols in [(2, 3), (3, 2), (4, 2), (5, 3), (3, 5), (6, 6)]:
    for _ in range(3):
        a = matrix(rows, cols)
        add_qr(a)
        add_lu(a)
        add_pinv(a)
        add_lstsq(a, matrix(rows, 2))

# Matrices whose QR iteration needs more steps than EISPACK's 30 between deflations; geev solves them.
add_eig(np.array([[4.6, -0.53, -5.73, -6.59, 1.43, -6.87], [-3.5, -6.82, -4.2, -5.66, 7.7, -0.35], [0.35, 4.13, -6.73, -6.28, -4.59, 6.07],
                  [-4.87, -0.83, 7.04, -2.3, -3.41, -7.3], [-9.94, -9.34, -9.71, -2.3, -4.3, -7.47], [0.69, -3.49, -2.12, -8.47, 1.86, -9.08]]))
add_eig(np.array([[-9.84, 9.62, 6.89, 7.52, -8.86, 1.95], [-6.96, 6.22, -1.3, -0.08, -6.05, -3.45], [9.02, -5.65, 3.1, 1.83, 7.3, 3.38],
                  [6.8, 1.52, 5.59, 2.89, -8.52, 3.12], [2.75, 1.79, 8.25, -5.93, -3.37, 1.48], [5.28, -0.69, 0.5, 6.89, 0.46, 0.15]]))

(FIXTURES / "matrix-decomposition-reference.json").write_text(
    json.dumps({"seed": SEED, "numpy": np.__version__, "scipy": scipy.__version__, "cases": cases}, indent=1) + "\n"
)
print(f"{len(cases)} cases")
