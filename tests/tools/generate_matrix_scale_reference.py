# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2"]
# ///
"""Reference values for MINVERSE, MDETERM, MSOLVE and MCHOLESKY on matrices near the largest and smallest numbers.

Writes tests/engine/fixtures/matrix-scale-reference.json, which tests/engine/test_matrixScaleReference.ts
compares the engine against. Each case is a matrix A (and for MSOLVE a B) of doubles: a well-conditioned
matrix with its whole, its rows, its columns or both shifted by powers of two far from 1.

"expected" is the exact answer for those doubles, worked in rational arithmetic and rounded once, or
"#NUM!" where it is past the largest number (or A is singular, for MINVERSE and MSOLVE; MDETERM is 0).
"numpy" is what numpy.linalg answers on A as written, for comparison only: its LAPACK elimination is
not scaled, so near the largest number it overflows to inf or nan, or answers a wrong matrix.
"numpyEquilibrated" is numpy on A shifted exactly by those powers of two and the answer shifted back;
it is checked here to agree with "expected" within the tolerance.
MCHOLESKY's square roots have no exact rational answer: its "expected" is numpy.linalg.cholesky on A
shifted exactly by an even power of two that brings it near 1, with L shifted back by half of it.

The tolerance is first-order rounding of a backward-stable elimination, entry by entry:
TOLERANCE·n times (|A⁻¹|·|A|·|A⁻¹|) for an inverse, (|A⁻¹|·|A|·|X| + |A⁻¹|·|B|) for a solution,
TOLERANCE·n·cond times |det| for a determinant, and CHOLESKY_TOLERANCE times the largest |L| for a
Cholesky factor; each at least SUBNORMAL_FLOOR.

Regenerate with:  uv run tests/tools/generate_matrix_scale_reference.py
"""

import json
import math
import random
from fractions import Fraction
from pathlib import Path

import numpy as np

SEED = 1365
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
CASES_PER_KIND = 12
MAX_SIDE = 5
LARGEST_CONDITION = 1e4
TOLERANCE = 1e-13
CHOLESKY_TOLERANCE = 1e-12
# A few units of the smallest number: an answer rounded to a subnormal keeps only this absolute accuracy.
SUBNORMAL_FLOOR = math.ldexp(1, -1070)
NUM = "#NUM!"

rng = random.Random(SEED)
cases = []


def exact(matrix):
    return [[Fraction(value) for value in row] for row in matrix]


def exact_inverse(a):
    """Gauss-Jordan in rationals; None when A is singular."""
    n = len(a)
    work = [row[:] + [Fraction(int(i == j)) for j in range(n)] for i, row in enumerate(exact(a))]
    for k in range(n):
        pivot = next((r for r in range(k, n) if work[r][k] != 0), None)
        if pivot is None:
            return None
        work[k], work[pivot] = work[pivot], work[k]
        lead = work[k][k]
        work[k] = [value / lead for value in work[k]]
        for r in range(n):
            if r != k and work[r][k] != 0:
                factor = work[r][k]
                work[r] = [value - factor * pivot_value for value, pivot_value in zip(work[r], work[k])]
    return [row[n:] for row in work]


def exact_determinant(a):
    n = len(a)
    work = exact(a)
    determinant = Fraction(1)
    for k in range(n):
        pivot = next((r for r in range(k, n) if work[r][k] != 0), None)
        if pivot is None:
            return Fraction(0)
        if pivot != k:
            work[k], work[pivot] = work[pivot], work[k]
            determinant = -determinant
        determinant *= work[k][k]
        for r in range(k + 1, n):
            factor = work[r][k] / work[k][k]
            work[r] = [value - factor * pivot_value for value, pivot_value in zip(work[r], work[k])]
    return determinant


def product(left, right):
    return [[sum((l * r for l, r in zip(row, column)), Fraction(0)) for column in zip(*right)] for row in left]


def absolute(matrix):
    return [[abs(value) for value in row] for row in matrix]


def rounded(value):
    """The double nearest a rational; None past the largest number."""
    try:
        return float(value)
    except OverflowError:
        return None


def rounded_matrix(matrix):
    values = [[rounded(value) for value in row] for row in matrix]
    return NUM if any(value is None for row in values for value in row) else values


def bound(value):
    as_double = rounded(Fraction(TOLERANCE) * value)
    return max(SUBNORMAL_FLOOR, as_double if as_double is not None else float(np.finfo(float).max))


def shifts(matrix):
    """Exact power-of-two exponents r, c with A·2^-(r_i + c_j) near 1, worked out on the exponents of the
    entries so no step underflows: r_i the largest in row i, c_j the largest in column j less its row's."""
    exponents = [[math.frexp(v)[1] if v != 0 else None for v in row] for row in matrix]
    rows = [max((e for e in row if e is not None), default=0) for row in exponents]
    columns = [max((e - r for e, r in zip(column, rows) if e is not None), default=0) for column in zip(*exponents)]
    return rows, columns


def balanced(matrix, rows, columns):
    return np.array([[math.ldexp(v, -r - c) for v, c in zip(row, columns)] for row, r in zip(matrix, rows)])


def numpy_or_error(compute):
    with np.errstate(all="ignore"):
        try:
            answer = np.asarray(compute(), dtype=float)
        except np.linalg.LinAlgError:
            return NUM
    if not np.all(np.isfinite(answer)):
        return NUM
    return answer.tolist() if answer.ndim else float(answer)


def numpy_inverse_equilibrated(a):
    rows, columns = shifts(a)
    inverse = numpy_or_error(lambda: np.linalg.inv(balanced(a, rows, columns)))
    if inverse == NUM:
        return NUM
    return rounded_matrix([[Fraction(v) * Fraction(2) ** (-c - r) for v, r in zip(row, rows)] for row, c in zip(inverse, columns)])


def add_inverse(a, label):
    n = len(a)
    inverse = exact_inverse(a)
    if inverse is None:
        expected, tolerance = NUM, [[0.0]]
    else:
        expected = rounded_matrix(inverse)
        spread = product(product(absolute(inverse), absolute(exact(a))), absolute(inverse))
        tolerance = [[bound(n * value) for value in row] for row in spread]
    equilibrated = numpy_inverse_equilibrated(a)
    if expected != NUM:
        assert equilibrated != NUM and all(
            abs(e - x) <= t for er, xr, tr in zip(expected, equilibrated, tolerance) for e, x, t in zip(er, xr, tr)
        ), (label, a)
    numpy = numpy_or_error(lambda: np.linalg.inv(np.array(a)))
    cases.append({"function": "MINVERSE", "label": label, "a": a, "expected": expected, "tolerance": tolerance, "numpy": numpy, "numpyEquilibrated": equilibrated})


def add_determinant(a, label):
    n = len(a)
    determinant = exact_determinant(a)
    as_double = rounded(determinant)
    expected = NUM if as_double is None else as_double
    rows, columns = shifts(a)
    condition = np.linalg.cond(balanced(a, rows, columns)) if determinant != 0 else 1.0
    tolerance = bound(n * Fraction(condition) * abs(determinant))
    with np.errstate(all="ignore"):
        sign, log_size = np.linalg.slogdet(balanced(a, rows, columns))
    shift = sum(rows) + sum(columns)
    equilibrated = rounded(Fraction(float(sign)) * Fraction(math.exp(log_size)) * Fraction(2) ** shift) if sign != 0 else 0.0
    if expected != NUM and abs(expected) > SUBNORMAL_FLOOR * 2**60:
        assert equilibrated is not None and abs(equilibrated - expected) <= tolerance + 1e-12 * abs(expected), (label, a)
    numpy = numpy_or_error(lambda: np.linalg.det(np.array(a)))
    cases.append({"function": "MDETERM", "label": label, "a": a, "expected": expected, "tolerance": tolerance, "numpy": numpy})


def add_solve(a, b, label):
    n = len(a)
    inverse = exact_inverse(a)
    if inverse is None:
        expected, tolerance = NUM, [[0.0]]
    else:
        x = product(inverse, exact(b))
        expected = rounded_matrix(x)
        spread = product(absolute(inverse), product(absolute(exact(a)), absolute(x)))
        spread_b = product(absolute(inverse), absolute(exact(b)))
        tolerance = [[bound(n * (s + t)) for s, t in zip(row, row_b)] for row, row_b in zip(spread, spread_b)]
    numpy = numpy_or_error(lambda: np.linalg.solve(np.array(a), np.array(b)))
    cases.append({"function": "MSOLVE", "label": label, "a": a, "b": b, "expected": expected, "tolerance": tolerance, "numpy": numpy})


def add_cholesky(a, label):
    half = math.floor((max(math.frexp(abs(v))[1] for row in a for v in row) - 1) / 2)
    scaled = np.array([[math.ldexp(v, -2 * half) for v in row] for row in a])
    try:
        lower = np.linalg.cholesky(scaled)
    except np.linalg.LinAlgError:
        expected, tolerance = NUM, 0.0
    else:
        expected = rounded_matrix([[Fraction(v) * Fraction(2) ** half for v in row] for row in lower.tolist()])
        tolerance = bound(Fraction(CHOLESKY_TOLERANCE / TOLERANCE) * max(abs(Fraction(v)) for row in lower.tolist() for v in row) * Fraction(2) ** half)
    numpy = numpy_or_error(lambda: np.linalg.cholesky(np.array(a)))
    cases.append({"function": "MCHOLESKY", "label": label, "a": a, "expected": expected, "tolerance": tolerance, "numpy": numpy})


def positive_definite(n):
    b = np.array([[round(rng.uniform(-10, 10), 6) for _ in range(n)] for _ in range(n)])
    return (b @ b.T + n * np.eye(n)).tolist()


def well_conditioned(n):
    while True:
        base = [[round(rng.uniform(-10, 10), 6) for _ in range(n)] for _ in range(n)]
        if np.linalg.cond(np.array(base)) < LARGEST_CONDITION:
            return base


def shifted(base, row_exponents, column_exponents):
    return [[math.ldexp(v, r + c) for v, c in zip(row, column_exponents)] for row, r in zip(base, row_exponents)]


def exponents(n, low, high):
    return [rng.randint(low, high) for _ in range(n)]


def near_largest(n):
    return [1020 - n] * n, [0] * n


def near_smallest(n):
    return [rng.randint(-1060, -1030)] * n, [0] * n


KINDS = {
    "whole near the largest": near_largest,
    "whole near the smallest": near_smallest,
    "rows far apart": lambda n: (exponents(n, -1000, 1000), [0] * n),
    "columns far apart": lambda n: ([0] * n, exponents(n, -1000, 1000)),
    "rows and columns far apart": lambda n: (exponents(n, -500, 500), exponents(n, -500, 500)),
}


def add_all(a, label, b=None):
    add_inverse(a, label)
    add_determinant(a, label)
    add_solve(a, b if b is not None else [[1.0] for _ in a], label)


# The issue's examples, and matrices that overflowed or underflowed elimination or the determinant's product.
add_all([[1e308, 1e308], [1e308, -1e308]], "issue: entries near the largest number")
add_all([[1.7e308, 1.7e308, 1.7e308], [1.7e308, -1.7e308, 1.7e308], [1.7e308, 1.7e308, -1.7e308]], "three rows near the largest number")
add_all([[3e200, 1e-200], [1e200, 2e-200]], "an entry past the range of its row")
add_all([[1e300, 1e-300], [1e300, 2e-300]], "a pivot past the range of its row")
add_all([[1e300, 0, 0], [0, 1e300, 0], [0, 0, 1e-300]], "a diagonal product passing the largest number")
add_all([[1e-300, 0, 0], [0, 1e-300, 0], [0, 0, 1e300]], "a diagonal product passing the smallest number")
add_all([[1e-310, 0], [0, 1e-310]], "an inverse past the largest number")
add_all([[3e-160, 1e-160], [1e-160, 2e-160]], "a subnormal determinant")
add_all([[1e200, 2e200], [3e200, 4e200]], "a determinant past the largest number")
add_all([[1e308, 1e308], [1e308, 1e308]], "singular near the largest number")

for kind, make in KINDS.items():
    for _ in range(CASES_PER_KIND):
        n = rng.randint(2, MAX_SIDE)
        row_exponents, column_exponents = make(n)
        a = shifted(well_conditioned(n), row_exponents, column_exponents)
        b = shifted([[round(rng.uniform(-10, 10), 6)] for _ in range(n)], row_exponents, [0])
        add_all(a, kind, b)

# MSOLVE with B far smaller or larger than A, so that B shifted with A's rows passes the range of a number.
for _ in range(CASES_PER_KIND):
    n = rng.randint(2, MAX_SIDE)
    row_exponents = exponents(n, -1000, 1000)
    a = shifted(well_conditioned(n), row_exponents, [0] * n)
    width = rng.randint(1, 2)
    b = shifted([[round(rng.uniform(-10, 10), 6) for _ in range(width)] for _ in range(n)], exponents(n, -1000, 1000), [0] * width)
    add_solve(a, b, "right side far from A")

# MCHOLESKY on positive definite matrices shifted near the largest and the smallest numbers.
add_cholesky([[1.7e308, 1.7e308, 1.7e308], [1.7e308, 1.71e308, 1.7e308], [1.7e308, 1.7e308, 1.72e308]], "three rows near the largest number")
add_cholesky([[4e-318, 2e-318], [2e-318, 3e-318]], "subnormal entries")
for _ in range(CASES_PER_KIND):
    n = rng.randint(2, MAX_SIDE)
    add_cholesky(shifted(positive_definite(n), [2 * rng.randint(495, 508)] * n, [0] * n), "near the largest number")
    add_cholesky(shifted(positive_definite(n), [-2 * rng.randint(505, 532)] * n, [0] * n), "near the smallest number")

FIXTURES.mkdir(parents=True, exist_ok=True)
(FIXTURES / "matrix-scale-reference.json").write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")


def agrees(answer, expected, tolerance):
    if answer == NUM or expected == NUM:
        return answer == expected
    if isinstance(expected, float):
        return abs(answer - expected) <= tolerance
    tolerances = tolerance if isinstance(tolerance, list) else [[tolerance] * len(row) for row in expected]
    return all(abs(a - e) <= t for ar, er, tr in zip(answer, expected, tolerances) for a, e, t in zip(ar, er, tr))


numpy_differs = sum(1 for case in cases if not agrees(case["numpy"], case["expected"], case["tolerance"]))
print(f"{len(cases)} cases; numpy.linalg on A as written differs from the exact answer on {numpy_differs}")
