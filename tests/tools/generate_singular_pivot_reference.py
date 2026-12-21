# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Reference verdicts for when MINVERSE, MDETERM, MSOLVE, MPOWER and MCOND find a matrix singular.

Writes tests/engine/fixtures/singular-pivot-reference.json, which tests/engine/test_getrfVerdict.ts compares
the engine against. Each case is a square matrix: exactly singular ones built from integer factors or with a
row or column a multiple of another, nearly singular but invertible ones (Hilbert matrices among them),
well-conditioned ones, ones that need rows exchanged, and each kind with rows and columns scaled across many
decades.

"singular" is whether LAPACK's getrf reaches an exact 0 pivot (scipy.linalg.lu_factor). The generator also
runs reference LAPACK's unblocked getf2 (idamax pivot, multipliers times 1/pivot from sfmin up, no fused multiply-add) and
stops if its verdict differs, so the fixture holds only cases where the two agree.
"detIsZero" is whether numpy.linalg.det answers 0 (it may underflow there); "inverse" is scipy's getrs inverse for well-conditioned invertible cases (else
null), and "cond1" numpy.linalg.cond(A, 1) for those.

Regenerate with:  uv run tests/tools/generate_singular_pivot_reference.py
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
import scipy.linalg as sl

SEED = 93
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
CASES_PER_KIND = 40
MAX_SIDE = 6
FACTOR_RANGE = 20
MULTIPLE_RANGE = 5
ENTRY_RANGE = 30
LARGEST_BINARY_SHIFT = 300
LARGEST_DECIMAL_SHIFT = 150
# An inverse is compared entry by entry only for a condition number below this.
WELL_CONDITIONED = 1e8
# LAPACK's sfmin: getf2 multiplies by 1/pivot from here up and divides below it.
SFMIN = 2.0**-1022

rng = random.Random(SEED)
# A singular case is meant to be singular, and a scaled determinant to overflow.
warnings.simplefilter("ignore", sl.LinAlgWarning)
warnings.simplefilter("ignore", RuntimeWarning)


def getf2_singular(matrix):
    a = [list(map(float, row)) for row in matrix]
    n = len(a)
    for k in range(n):
        pivot = max(range(k, n), key=lambda i: (abs(a[i][k]), -i))
        if a[pivot][k] == 0:
            return True
        a[k], a[pivot] = a[pivot], a[k]
        pivot_value = a[k][k]
        for i in range(k + 1, n):
            factor = a[i][k] * (1 / pivot_value) if abs(pivot_value) >= SFMIN else a[i][k] / pivot_value
            for j in range(k + 1, n):
                a[i][j] = a[i][j] - factor * a[k][j]
    return False


def integers(rows, cols, bound):
    return [[rng.randint(-bound, bound) for _ in range(cols)] for _ in range(rows)]


def low_rank():
    n = rng.randint(2, MAX_SIDE)
    rank = rng.randint(1, n - 1)
    return (np.array(integers(n, rank, FACTOR_RANGE)) @ np.array(integers(rank, n, FACTOR_RANGE))).astype(float)


def repeated(axis):
    n = rng.randint(2, MAX_SIDE)
    a = np.array(integers(n, n, ENTRY_RANGE), dtype=float)
    source, target = rng.sample(range(n), 2)
    multiple = rng.randint(-MULTIPLE_RANGE, MULTIPLE_RANGE)
    if axis == 0:
        a[target] = a[source] * multiple
    else:
        a[:, target] = a[:, source] * multiple
    return a


def nearly_singular():
    n = rng.randint(2, MAX_SIDE)
    np_rng = np.random.default_rng(rng.getrandbits(32))
    u, _, vt = np.linalg.svd(np_rng.normal(size=(n, n)))
    return (u * np.logspace(0, -rng.uniform(6, 15), n)) @ vt


def well():
    n = rng.randint(1, MAX_SIDE)
    return np.random.default_rng(rng.getrandbits(32)).normal(size=(n, n))


def scaling(n):
    if rng.random() < 0.5:
        return 2.0 ** np.array([rng.randint(-LARGEST_BINARY_SHIFT, LARGEST_BINARY_SHIFT) for _ in range(n)])
    return 10.0 ** np.array([rng.randint(-LARGEST_DECIMAL_SHIFT, LARGEST_DECIMAL_SHIFT) for _ in range(n)])


def scaled(make):
    a = make()
    n = len(a)
    return (scaling(n)[:, None] * a) * scaling(n)[None, :]


def hilbert(n):
    return [[1 / (i + j + 1) for j in range(n)] for i in range(n)]


FIXED = [
    ("issue example, identical columns", [[11, 11], [15, 15]]),
    ("identical columns, the larger row first", [[15, 15], [11, 11]]),
    ("3x3 rank 2", [[1, 2, 3], [2, 4, 7], [3, 6, 10]]),
    ("1..9, exactly singular, no exact 0 pivot", [[1, 2, 3], [4, 5, 6], [7, 8, 9]]),
    ("identity", np.eye(4).tolist()),
    ("1x1 zero", [[0]]),
    ("1x1", [[-3]]),
    ("zero column", [[1, 0], [2, 0]]),
    ("3x3 zero", [[0, 0, 0], [0, 0, 0], [0, 0, 0]]),
    ("exchange needed, zero diagonal", [[0, 1], [1, 0]]),
    ("cyclic permutation", [[0, 0, 1], [1, 0, 0], [0, 1, 0]]),
    ("exchange needed, tiny first pivot", [[1e-20, 1], [1, 1]]),
    *[(f"Hilbert {n}x{n}", hilbert(n)) for n in range(2, 13)],
    ("1/pivot rounds apart when shifted, invertible", [[9e307, 0.9000000000000001], [1e308, 1]]),
    ("1/pivot rounds apart when shifted, singular", [[5e307, 0.7142857142857143], [7e307, 1]]),
    ("identical columns, a later column past the largest number", [[11, 11, 8e307], [15, 15, -1.5e308], [0, 0, 1]]),
    ("identical columns, pivot below sfmin", [[19 * 2.0**-1027, 19 * 2.0**-1027], [21 * 2.0**-1027, 21 * 2.0**-1027]]),
    ("subnormal diagonal", [[2.0**-1060, 0], [0, 2.0**-1060]]),
    ("subnormal singular", [[1e-310, 2e-310], [2e-310, 4e-310]]),
]
KINDS = [
    ("integer low rank", low_rank),
    ("row multiple", lambda: repeated(0)),
    ("column multiple", lambda: repeated(1)),
    ("nearly singular", nearly_singular),
    ("well-conditioned", well),
    ("scaled low rank", lambda: scaled(low_rank)),
    ("scaled column multiple", lambda: scaled(lambda: repeated(1))),
    ("scaled well-conditioned", lambda: scaled(well)),
]


def case(label, matrix):
    a = np.array(matrix, dtype=float)
    lu, pivots = sl.lu_factor(a, check_finite=False)
    singular = bool(np.any(np.diag(lu) == 0))
    if singular != getf2_singular(a.tolist()):
        raise SystemExit(f"getrf and getf2 disagree on {a.tolist()}")
    cond1 = None if singular else float(np.linalg.cond(a, 1))
    keep_inverse = cond1 is not None and cond1 < WELL_CONDITIONED and bool(np.all(np.isfinite(sl.lu_solve((lu, pivots), np.eye(len(a))))))
    inverse = sl.lu_solve((lu, pivots), np.eye(len(a)), check_finite=False).tolist() if keep_inverse else None
    return {"label": label, "a": a.tolist(), "singular": singular, "detIsZero": bool(np.linalg.det(a) == 0), "inverse": inverse, "cond1": cond1 if keep_inverse else None}


cases = [case(label, matrix) for label, matrix in FIXED]
cases += [case(label, make()) for label, make in KINDS for _ in range(CASES_PER_KIND)]
FIXTURES.mkdir(parents=True, exist_ok=True)
(FIXTURES / "singular-pivot-reference.json").write_text(json.dumps({"cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases, {sum(c['singular'] for c in cases)} singular")
