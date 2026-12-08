# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "pandas==3.0.5", "scipy==1.18.1"]
# ///
"""Reference p values for CORREL.TEST and the Kendall matrix of CORRMATRIX.

Writes tests/engine/fixtures/correlation-tests-reference.json and
tests/engine/fixtures/corrmatrix-kendall-reference.json, which tests/engine/test_correlationTests.ts
compares the engine against at a relative error of 1e-9.

Each p value is computed here from exact arithmetic where the statistic allows it: Pearson's r and
Spearman's rho as fractions of the rounded inputs, their two-sided p as I_{1-r^2}((n-2)/2, 1/2)
(scipy.special.betainc on the exact 1 - r^2); Kendall's S and tie counts in Python integers, the
exact p by counting permutations by their inversions, and the normal p from the tie-corrected
variance. Each is then checked against what scipy.stats.pearsonr, spearmanr and kendalltau answer
by default; a perfect correlation, where scipy's floating r falls a hair short of 1, is checked
against the exact answer only. The Kendall matrices are pandas' DataFrame.corr(method="kendall"),
except on the diagonal of a column holding fewer than two distinct numbers: pandas writes 1 there
for Kendall alone (it skips the computation for i == j), where its Pearson and Spearman write NaN and
KENDALL of the column with itself is #DIV/0!, so the engine keeps #DIV/0! for every method.
Regenerate with:  python3 tests/tools/generate_correlation_tests_reference.py
(or uv run tests/tools/generate_correlation_tests_reference.py)
"""

import json
import math
import random
import warnings
from fractions import Fraction
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import special, stats

SEED = 1084
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
SCIPY_TOLERANCE = 1e-9
# scipy chooses the exact Kendall p for untied samples up to this size.
KENDALL_EXACT_SIZE = 33

rng = random.Random(SEED)
cases = []
matrices = []


def range_of(column, length):
    return f"{LETTERS[column]}1:{LETTERS[column]}{length}"


def exact(values):
    return [Fraction(str(v)) for v in values]


def pearson_exact(xs, ys):
    xs, ys = exact(xs), exact(ys)
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    sxx = sum((x - mx) ** 2 for x in xs)
    syy = sum((y - my) ** 2 for y in ys)
    if sxx == 0 or syy == 0:
        return None
    return sxy, sxx * syy  # r = sxy / sqrt(product), r^2 = sxy^2 / product


def mid_ranks(values):
    order = sorted(range(len(values)), key=lambda i: values[i])
    ranks, start = [Fraction(0)] * len(values), 0
    while start < len(order):
        stop = start
        while stop < len(order) and values[order[stop]] == values[order[start]]:
            stop += 1
        for position in range(start, stop):
            ranks[order[position]] = Fraction(start + 1 + stop, 2)
        start = stop
    return ranks


def r_tail(cross, product, n):
    """Two-sided p of r = cross / sqrt(product) over n pairs: I_{1-r^2}((n-2)/2, 1/2)."""
    complement = 1 - cross * cross / product
    return float(special.betainc((n - 2) / 2, 0.5, float(complement)))


def mahonian_cumulative(n, c):
    """How many permutations of n have at most c inversions, in integers."""
    counts = [1]
    for j in range(2, n + 1):
        nxt = [0] * min(len(counts) + j - 1, c + 1)
        for k in range(len(nxt)):
            nxt[k] = sum(counts[k - i] for i in range(j) if 0 <= k - i < len(counts))
        counts = nxt
    return sum(counts[: c + 1])


def tie_groups(values):
    groups = {}
    for value in values:
        groups[value] = groups.get(value, 0) + 1
    return [t for t in groups.values() if t > 1]


def kendall_p(xs, ys):
    n = len(xs)
    pairs = [(i, j) for i in range(n) for j in range(i + 1, n)]
    sign = lambda v: (v > 0) - (v < 0)
    s = sum(sign(xs[j] - xs[i]) * sign(ys[j] - ys[i]) for i, j in pairs)
    tx, ty = tie_groups(xs), tie_groups(ys)
    tot = n * (n - 1) // 2
    xtie, ytie = sum(t * (t - 1) // 2 for t in tx), sum(t * (t - 1) // 2 for t in ty)
    if xtie == tot or ytie == tot:
        return None
    if xtie == 0 and ytie == 0:
        dis = (tot - s) // 2
        if n <= KENDALL_EXACT_SIZE or min(dis, tot - dis) <= 1:
            c = min(dis, tot - dis)
            if 4 * c == n * (n - 1):
                return 1.0
            return float(min(Fraction(1), Fraction(2 * mahonian_cumulative(n, c), math.factorial(n))))
    m = n * (n - 1)
    x0, y0 = sum(t * (t - 1) * (t - 2) for t in tx), sum(t * (t - 1) * (t - 2) for t in ty)
    x1, y1 = sum(t * (t - 1) * (2 * t + 5) for t in tx), sum(t * (t - 1) * (2 * t + 5) for t in ty)
    var = Fraction(m * (2 * n + 5) - x1 - y1, 18) + Fraction(2 * xtie * ytie, m) + Fraction(x0 * y0, 9 * m * (n - 2))
    return float(special.erfc(abs(s) / math.sqrt(var) / math.sqrt(2)))


def expected(method, xs, ys):
    n = len(xs)
    if method == "kendall":
        return kendall_p(xs, ys)
    sides = (xs, ys) if method == "pearson" else (mid_ranks(xs), mid_ranks(ys))
    fit = pearson_exact(*sides)
    if fit is None:
        return None
    if n == 2:
        return 1.0 if method == "pearson" else None
    return r_tail(*fit, n)


def scipy_p(method, xs, ys):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        if method == "pearson":
            return float(stats.pearsonr(xs, ys).pvalue)
        if method == "spearman":
            return float(stats.spearmanr(xs, ys).pvalue)
        return float(stats.kendalltau(xs, ys).pvalue)


def perfect(xs, ys, method):
    sides = (xs, ys) if method != "spearman" else (mid_ranks(xs), mid_ranks(ys))
    fit = pearson_exact(*sides)
    return fit is not None and fit[0] * fit[0] == fit[1]


def add(xs, ys, method):
    p = expected(method, xs, ys)
    reference = scipy_p(method, xs, ys)
    if p is None:
        assert math.isnan(reference), (method, xs, ys, reference)
        value = "#DIV/0!"
    else:
        if not (perfect(xs, ys, method) and method != "kendall"):
            assert abs(p - reference) <= SCIPY_TOLERANCE * abs(p) + 1e-300, (method, xs, ys, p, reference)
        value = repr(p)
    n = len(xs)
    argument = "" if method == "pearson" and rng.random() < 0.5 else f',"{method}"'
    cases.append({"formula": f"=CORREL.TEST({range_of(0, n)},{range_of(1, n)}{argument})", "columns": [xs, ys], "value": value})


def rounded(count, digits, low=-50.0, high=150.0):
    return [round(rng.uniform(low, high), digits) for _ in range(count)]


def distinct(count):
    return rng.sample(range(-500, 500), count)


def correlated(xs, noise):
    return [round(x * 0.7 + rng.gauss(0, noise), 1) for x in xs]


METHODS = ["pearson", "spearman", "kendall"]

# The issue's example: x = 1..6, y = 2,1,4,3,6,5.
for method in METHODS:
    add([1, 2, 3, 4, 5, 6], [2, 1, 4, 3, 6, 5], method)

# Generated samples: ties from rounding, untied small samples (exact Kendall), untied samples past
# the exact size (normal Kendall), correlated pairs (small p), two pairs, perfect and constant sides.
for _ in range(40):
    n = rng.randint(3, 60)
    xs = rounded(n, rng.choice([0, 1, 2]))
    ys = correlated(xs, rng.choice([5, 30, 200])) if rng.random() < 0.5 else rounded(n, rng.choice([0, 1, 2]))
    add(xs, ys, rng.choice(METHODS))
for n in [3, 4, 5, 8, 12, 20, 33, 34, 40, 60]:
    add(distinct(n), distinct(n), "kendall")
    xs = distinct(n)
    add(xs, [x + rng.randint(-60, 60) for x in xs], "kendall")
for method in METHODS:
    add([1, 2], [3, 5], method)
    add([1, 2, 3, 4, 5], [2, 4, 6, 8, 10], method)
    add([1, 2, 3, 4, 5], [5, 4, 3, 2, 1], method)
    add([1, 2, 3, 4], [7, 7, 7, 7], method)
    add([3, 1, 2, 2, 5, 4, 4, 4], [1, 1, 2, 3, 3, 3, 5, 4], method)
    add(list(range(1, 41)), list(range(1, 40)) + [0], method)


# ---------------------------------------------------------------- CORRMATRIX(range, "kendall")

def matrix_case(columns):
    frame = pd.DataFrame({LETTERS[i]: pd.Series(column, dtype="float64") for i, column in enumerate(columns)})
    corr = frame.corr(method="kendall").to_numpy().copy()
    for i, column in enumerate(columns):
        if len({cell for cell in column if cell is not None}) < 2:
            corr[i][i] = np.nan
    values = [["#DIV/0!" if np.isnan(cell) else repr(float(cell)) for cell in row] for row in corr]
    height = max(len(column) for column in columns)
    cells = [[None if row >= len(column) or column[row] is None else column[row] for row in range(height)] for column in columns]
    matrices.append({"formula": f'=CORRMATRIX(A1:{LETTERS[len(columns) - 1]}{height},"kendall")', "columns": cells, "values": values})


for _ in range(8):
    n, width = rng.randint(4, 30), rng.randint(2, 4)
    columns = [rounded(n, rng.choice([0, 1])) for _ in range(width)]
    for column in columns:
        for row in rng.sample(range(n), rng.randint(0, 2)):
            column[row] = None
    matrix_case(columns)
matrix_case([[1, 2, 3, 4, 5, 6], [2, 1, 4, 3, 6, 5], [4, 4, 4, 4, 4, 4]])

for name, written in [("correlation-tests-reference.json", cases), ("corrmatrix-kendall-reference.json", matrices)]:
    (FIXTURES / name).write_text(json.dumps({"seed": SEED, "cases": written}, indent=1) + "\n")
    print(f"{len(written)} cases -> {FIXTURES / name}")
