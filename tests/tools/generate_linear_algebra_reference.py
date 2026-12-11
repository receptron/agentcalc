# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2"]
# ///
"""Reference values for MSOLVE, MEIGEN, MSVD, MCHOLESKY, MRANK, MTRACE and MNORM, from numpy.linalg.

Writes tests/engine/fixtures/linear-algebra-reference.json, which tests/engine/test_linearAlgebra.ts
compares the engine against. Each case's matrix goes from A1 (MSOLVE's B in the columns after it);
"expected" is the spilled answer, or the error the engine answers where numpy raises LinAlgError
("Singular matrix", "not positive definite") or ValueError (not square).

numpy's vector signs are implementation-defined: each eigenvector, and each left singular vector
with its right one, is turned so its component of largest magnitude (the first within 1e-9 of it)
is positive, as the engine does. Vectors are written only where the neighbouring values are far
apart (GAP), so they are determined to the tolerance; elsewhere only the values are.

Regenerate with:  uv run tests/tools/generate_linear_algebra_reference.py
"""

import json
import random
from pathlib import Path

import numpy as np

SEED = 1100
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
CASES_PER_SHAPE = 3
MAX_SIDE = 6
# Neighbouring eigen or singular values at least this share of the largest apart.
GAP = 0.05
SIGN_TIE = 1e-9
# The answer's rounding against numpy's, relative to the largest magnitude involved.
TOLERANCE = 1e-11
# MSOLVE's tolerance is TOLERANCE times this share of cond(A)·max|x|, so 1e-13·cond(A)·max|x|.
SOLVE_SHARE = 0.01

rng = random.Random(SEED)
cases = []


def column_letter(index):
    return chr(ord("A") + index)


def range_of(first_column, rows, columns):
    return f"{column_letter(first_column)}1:{column_letter(first_column + columns - 1)}{rows}"


def matrix_range(a):
    return range_of(0, len(a), len(a[0]))


def as_rows(matrix):
    return [[float(value) for value in row] for row in np.asarray(matrix, dtype=float).reshape(np.shape(matrix)[0], -1)]


def signed(vector):
    largest = np.max(np.abs(vector))
    lead = next(value for value in vector if abs(value) >= largest * (1 - SIGN_TIE))
    return -vector if lead < 0 else vector


def add(formula, rows, expected, scale=1.0):
    """`scale`: the magnitude the answer's rounding is relative to."""
    tolerance = TOLERANCE * max(1.0, float(scale))
    cases.append({"formula": formula, "rows": rows, "expected": expected, "tolerance": tolerance})


def well_separated(values, scale):
    return values.size < 2 or np.min(np.diff(np.sort(values))) > GAP * scale


def random_matrix(rows, columns, integers=False):
    if integers:
        return [[rng.randint(-9, 9) for _ in range(columns)] for _ in range(rows)]
    return [[round(rng.uniform(-10, 10), 6) for _ in range(columns)] for _ in range(rows)]


def add_solve(a, b):
    formula = f"=MSOLVE({matrix_range(a)},{range_of(len(a[0]), len(b), len(b[0]))})"
    rows = [row_a + row_b for row_a, row_b in zip(a, b)]
    try:
        x = np.linalg.solve(np.array(a, dtype=float), np.array(b, dtype=float))
    except np.linalg.LinAlgError as error:
        assert "Singular" in str(error), error
        add(formula, rows, "#NUM!")
        return
    # The error bound of a backward-stable solve: the condition number times the answer's size.
    condition = np.linalg.cond(np.array(a, dtype=float))
    add(formula, rows, as_rows(x), np.max(np.abs(x)) * condition * SOLVE_SHARE)


def add_eigen(a):
    values, vectors = np.linalg.eigh(np.array(a, dtype=float))
    scale = np.max(np.abs(a)) or 1
    add(f'=MEIGEN({matrix_range(a)},"values")', a, [list(map(float, values))], scale)
    if well_separated(values, scale):
        columns = [signed(vectors[:, j]) for j in range(len(a))]
        add(f"=MEIGEN({matrix_range(a)})", a, [list(map(float, values))] + as_rows(np.array(columns).T), scale)


def add_svd(a):
    u, s, vt = np.linalg.svd(np.array(a, dtype=float), full_matrices=False)
    scale = np.max(np.abs(a)) or 1
    add(f'=MSVD({matrix_range(a)},"values")', a, [list(map(float, s))], scale)
    if well_separated(s, scale) and s[-1] > GAP * scale:
        signs = [1.0 if np.array_equal(signed(u[:, j]), u[:, j]) else -1.0 for j in range(len(s))]
        u_signed = u * signs
        v_signed = vt.T * signs
        add(f"=MSVD({matrix_range(a)})", a, [list(map(float, s))] + as_rows(u_signed) + as_rows(v_signed), scale)
        add(f'=MSVD({matrix_range(a)},"V")', a, as_rows(v_signed), scale)


def add_cholesky(a):
    try:
        lower = np.linalg.cholesky(np.array(a, dtype=float))
    except np.linalg.LinAlgError as error:
        assert "not positive definite" in str(error), error
        add(f"=MCHOLESKY({matrix_range(a)})", a, "#NUM!")
        return
    add(f"=MCHOLESKY({matrix_range(a)})", a, as_rows(lower), np.max(np.abs(a)))


def add_scalar(formula, a, value, scale=1.0):
    add(formula, a, [[float(value)]], scale)


def add_norms(a):
    array = np.array(a, dtype=float)
    scale = np.sum(np.abs(array))
    add_scalar(f"=MNORM({matrix_range(a)})", a, np.linalg.norm(array), scale)
    vector = array.shape[0] == 1 or array.shape[1] == 1
    orders = [1, 2, 3, 0.5, 0, -1, "inf", "-inf", "fro", "nuc"] if vector else [1, -1, 2, -2, "inf", "-inf", "fro", "nuc"]
    for order in orders:
        numpy_order = {"inf": np.inf, "-inf": -np.inf}.get(order, order) if isinstance(order, str) else order
        target = array.ravel() if vector and not isinstance(numpy_order, str) else array
        written = f'"{order}"' if isinstance(order, str) else repr(order)
        add_scalar(f"=MNORM({matrix_range(a)},{written})", a, np.linalg.norm(target, numpy_order), scale)


def add_trace(a):
    add_scalar(f"=MTRACE({matrix_range(a)})", a, np.trace(np.array(a, dtype=float)), np.sum(np.abs(a)))


def symmetric(n):
    b = np.array(random_matrix(n, n))
    return as_rows((b + b.T) / 2)


def positive_definite(n):
    b = np.array(random_matrix(n, n))
    return as_rows(b @ b.T + n * np.eye(n))


def low_rank(rows, columns, rank):
    return as_rows(np.array(random_matrix(rows, rank, True)) @ np.array(random_matrix(rank, columns, True)))


# The issue's examples.
add_solve([[3, 1], [1, 2]], [[9], [8]])
add_eigen([[2, 1], [1, 3]])
add_svd([[3, 1], [1, 3]])
add_cholesky([[2, 1], [1, 3]])
add_scalar("=MRANK(A1:B2)", [[1, 2], [2, 4]], np.linalg.matrix_rank(np.array([[1, 2], [2, 4]])))
add_norms([[1, 2], [3, 4]])

# Length 1.
add_solve([[4.0]], [[2.0]])
add_eigen([[-3.5]])
add_svd([[-3.5]])
add_cholesky([[9.0]])
add_cholesky([[0.0]])
add_cholesky([[-1.0]])
add_trace([[7.0]])
add_norms([[-2.5]])

# Singular and not positive definite, exactly so in floating point.
add_solve([[1, 2], [2, 4]], [[1], [2]])
add_solve([[0, 0], [0, 0]], [[1], [1]])
add_solve([[1, 2, 3], [2, 4, 6], [1, 0, 1]], [[1], [2], [3]])
add_cholesky([[1, 2], [2, 1]])
add_cholesky([[1, 1], [1, 1]])
add_cholesky([[4, 2, 0], [2, 1, 0], [0, 0, 1]])

# Ill-conditioned: Hilbert matrices.
for n in range(3, 8):
    hilbert = [[1 / (i + j + 1) for j in range(n)] for i in range(n)]
    add_solve(hilbert, [[1.0] for _ in range(n)])
    add_eigen(hilbert)

# Repeated eigenvalues and singular values: values only.
add_eigen([[2.0, 0.0], [0.0, 2.0]])
add_eigen([[1.0, 1.0, 1.0], [1.0, 1.0, 1.0], [1.0, 1.0, 1.0]])
add_svd([[1.0, 0.0], [0.0, 1.0], [0.0, 0.0]])

# One whose SVD sweep cycled once a cross term reached the rounding of the dot product measuring it.
SWEEP_CYCLE = [
    [-100.505681291619, 64.848997599733, 60.844522768836, -98.076947006569],
    [-33.852474711564, 2.176580117785, 37.218331684568, 21.851750919020997],
    [-25.267992693842, 6.078713075726, 24.314135581643, -7.768710841894],
    [21.292407832018995, -28.798707210113, -63.474738067836, 25.988213692625003],
]
add_svd(SWEEP_CYCLE)
add_norms(SWEEP_CYCLE)
add_scalar(f"=MRANK({matrix_range(SWEEP_CYCLE)})", SWEEP_CYCLE, np.linalg.matrix_rank(np.array(SWEEP_CYCLE)))

for n in range(1, MAX_SIDE + 1):
    for _ in range(CASES_PER_SHAPE):
        a = random_matrix(n, n, integers=rng.random() < 0.3)
        add_solve(a, random_matrix(n, rng.randint(1, 3)))
        add_eigen(symmetric(n))
        add_cholesky(positive_definite(n))
        add_trace(a)
    for m in range(1, MAX_SIDE + 1):
        a = random_matrix(m, n)
        add_svd(a)
        add_norms(a)
        add_scalar(f"=MRANK({matrix_range(a)})", a, np.linalg.matrix_rank(np.array(a)))
        rank = rng.randint(0, min(m, n))
        deficient = low_rank(m, n, rank) if rank > 0 else as_rows(np.zeros((m, n)))
        add_scalar(f"=MRANK({matrix_range(deficient)},1E-8)", deficient, np.linalg.matrix_rank(np.array(deficient), tol=1e-8))

FIXTURES.mkdir(parents=True, exist_ok=True)
(FIXTURES / "linear-algebra-reference.json").write_text(json.dumps({"seed": SEED, "numpy": np.__version__, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases")
