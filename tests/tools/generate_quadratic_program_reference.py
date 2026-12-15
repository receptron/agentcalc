# /// script
# requires-python = ">=3.12"
# dependencies = ["cvxpy==1.9.4", "numpy==2.5.5"]
# ///
"""QUADPROG against cvxpy 1.9.4 (Clarabel): writes tests/engine/fixtures/quadratic-program-reference.json.

Run: uv run tests/tools/generate_quadratic_program_reference.py

Each case is a formula with array arguments and cvxpy's answer: "optimal" with the objective ½·xᵀ·Q·x + c·x and x,
"infeasible" or "unbounded". x is pinned where the minimiser is unique, which cvxpy
decides from the optimal cone at x*; otherwise just the objective is. Hand-written cases cover the issue's minimum-variance shape, equalities alone, a
plain linear program (Q = 0), a degenerate vertex, two programs whose minimisers fill a segment, and each failure; generated ones draw Q = BᵀB (+ I when definite),
c, rows that a drawn point meets (some at equality) and boxes around it.
"""

import json
from pathlib import Path

import cvxpy as cp
import numpy as np

SEED = 20261215
DEFINITE = 60
SEMIDEFINITE = 30
MAX_VARIABLES = 5
MAX_INEQUALITIES = 4
MAX_EQUALITIES = 2
RETURNS_DAYS = 40
CLARABEL_TOLERANCE = 1e-11
# A side counts as active at x* within this share of its terms; a cone direction this short counts as zero.
ACTIVE_SHARE = 1e-9
CONE_ZERO = 1e-6
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "quadratic-program-reference.json"

rng = np.random.default_rng(SEED)


def number(value):
    value = float(value)
    return int(value) if value == int(value) else value


def literal(matrix):
    """An array literal: rows joined by ';', columns by ','."""
    rows = np.atleast_2d(matrix)
    return "{" + ";".join(",".join(repr(number(v)) for v in row) for row in rows) + "}"


def row_literal(values):
    return "{" + ",".join(repr(number(v)) for v in values) + "}"


def column_literal(values):
    return "{" + ";".join(repr(number(v)) for v in values) + "}"


def bound_cell(value):
    return '"inf"' if value == np.inf else '"-inf"' if value == -np.inf else repr(number(value))


def bounds_literal(lower, upper):
    return "{" + ";".join(f"{bound_cell(lo)},{bound_cell(hi)}" for lo, hi in zip(lower, upper)) + "}"


def formula(q, c, a_ub, b_ub, a_eq, b_eq, bounds):
    """QUADPROG's formula; rows and bounds left out when absent, as the sheet would write them."""
    args = [literal(q), row_literal(c)]
    args += [literal(a_ub), column_literal(b_ub)] if len(b_ub) else ["", ""]
    args += [literal(a_eq), column_literal(b_eq)] if len(b_eq) else ["", ""]
    if bounds is not None:
        args.append(bounds_literal(*bounds))
    while args[-1] == "":
        args.pop()
    return "=QUADPROG(" + ", ".join(args) + ")"


def feasible_set(x, c, a_ub, b_ub, a_eq, b_eq, bounds):
    """The rows and boxes on x; bounds None is QUADPROG's default, every x 0 or more."""
    n = len(c)
    lower, upper = bounds if bounds is not None else ([0.0] * n, [np.inf] * n)
    constraints = [x[j] >= lower[j] for j in range(n) if np.isfinite(lower[j])]
    constraints += [x[j] <= upper[j] for j in range(n) if np.isfinite(upper[j])]
    constraints += [np.atleast_2d(a_ub) @ x <= b_ub] if len(b_ub) else []
    constraints += [np.atleast_2d(a_eq) @ x == b_eq] if len(b_eq) else []
    return constraints


def clarabel(problem):
    problem.solve(solver=cp.CLARABEL, tol_gap_abs=CLARABEL_TOLERANCE, tol_gap_rel=CLARABEL_TOLERANCE, tol_feas=CLARABEL_TOLERANCE)
    return problem


def solve(q, c, a_ub, b_ub, a_eq, b_eq, bounds):
    """cvxpy's status, objective and x."""
    x = cp.Variable(len(c))
    objective = 0.5 * cp.quad_form(x, cp.psd_wrap(q)) + c @ x
    problem = clarabel(cp.Problem(cp.Minimize(objective), feasible_set(x, c, a_ub, b_ub, a_eq, b_eq, bounds)))
    return problem.status, problem.value, x.value


def scaled(rows):
    """Each row over its largest entry, so a cone constraint does not depend on the row's units."""
    rows = np.atleast_2d(rows)
    largest = np.abs(rows).max(axis=1, keepdims=True) if rows.size else rows
    return rows / np.where(largest > 0, largest, 1)


def is_active(gap, terms):
    return gap <= ACTIVE_SHARE * (1 + terms)


def optimal_cone(d, q, c, a_ub, b_ub, a_eq, bounds, optimum):
    """Directions from x* that keep it optimal and feasible: Q·d = 0, c·d = 0, A_eq·d = 0, no active side crossed."""
    n = len(c)
    lower, upper = bounds if bounds is not None else ([0.0] * n, [np.inf] * n)
    cone = [scaled(q) @ d == 0, scaled(c) @ d == 0, cp.abs(d) <= 1]
    cone += [scaled(a_eq) @ d == 0] if len(a_eq) else []
    gaps = b_ub - np.atleast_2d(a_ub) @ optimum if len(b_ub) else []
    active = [i for i, gap in enumerate(gaps) if is_active(gap, np.abs(a_ub[i]) @ np.abs(optimum) + abs(b_ub[i]))]
    cone += [scaled(a_ub[active]) @ d <= 0] if active else []
    cone += [d[j] >= 0 for j in range(n) if np.isfinite(lower[j]) and is_active(optimum[j] - lower[j], abs(lower[j]) + abs(optimum[j]))]
    cone += [d[j] <= 0 for j in range(n) if np.isfinite(upper[j]) and is_active(upper[j] - optimum[j], abs(upper[j]) + abs(optimum[j]))]
    return cone


def is_unique(q, c, a_ub, b_ub, a_eq, b_eq, bounds, optimum):
    """Whether x* is the only minimiser: the problem is convex, so the optimal set is a point iff the optimal cone at x*
    is {0}; any other cone direction reaches |d_j| = 1, so the answer is about 0 or about 1, never in between."""
    d = cp.Variable(len(c))
    cone = optimal_cone(d, q, c, a_ub, b_ub, a_eq, bounds, optimum)
    reach = [cp.Problem(cp.Maximize(sign * d[j]), cone) for j in range(len(c)) for sign in (1, -1)]
    return all(problem.solve(solver=cp.CLARABEL) <= CONE_ZERO for problem in reach)


def case(label, q, c, a_ub=(), b_ub=(), a_eq=(), b_eq=(), bounds=None):
    q, c = np.array(q, dtype=float), np.array(c, dtype=float)
    a_ub, b_ub, a_eq, b_eq = (np.array(v, dtype=float) for v in (a_ub, b_ub, a_eq, b_eq))
    status, value, x = solve(q, c, a_ub, b_ub, a_eq, b_eq, bounds)
    entry = {"label": label, "formula": formula(q, c, a_ub, b_ub, a_eq, b_eq, bounds), "status": status}
    if status == cp.OPTIMAL:
        entry |= {"fun": float(value), "x": [float(v) for v in x], "unique": is_unique(q, c, a_ub, b_ub, a_eq, b_eq, bounds, x)}
    elif status not in (cp.INFEASIBLE, cp.UNBOUNDED):
        raise RuntimeError(f"{label}: cvxpy status {status}")
    return entry


def minimum_variance():
    """The issue's example shape: weights summing to 1 in [0, 1] minimising the variance, Q = 2·covariance."""
    returns = rng.normal(0.0005, 0.01, size=(RETURNS_DAYS, 5))
    q = np.round(2 * np.cov(returns, rowvar=False), 9)
    return case("minimum-variance weights", q, [0] * 5, a_eq=[[1] * 5], b_eq=[1], bounds=([0] * 5, [1] * 5))


def hand_written():
    free = ([-np.inf, -np.inf], [np.inf, np.inf])
    return [
        minimum_variance(),
        case("one inequality", [[2, 0], [0, 2]], [-2, -5], [[1, 2]], [3]),
        case("MATLAB's quadprog example", [[1, -1], [-1, 2]], [-2, -6], [[1, 1], [-1, 2], [2, 1]], [2, 2, 3]),
        case("equalities only, free", [[4, 1], [1, 2]], [1, 1], a_eq=[[1, 1]], b_eq=[1], bounds=free),
        case("unconstrained, free", [[3, 1], [1, 2]], [1, -4], bounds=free),
        case("a linear program (Q = 0)", [[0, 0], [0, 0]], [-1, -2], [[1, 1], [1, 3]], [4, 6]),
        case("degenerate vertex", [[1, 0], [0, 1]], [-3, -3], [[1, 1], [1, 0], [0, 1], [2, 1]], [2, 1, 1, 3]),
        case("semidefinite, bounded by a box", [[1, 1], [1, 1]], [-1, 0], bounds=([-2, -2], [2, 2])),
        case("a linear program whose minimisers fill an edge", [[0, 0], [0, 0]], [-1, -1], [[1, 1]], [2]),
        case("semidefinite, minimisers along a valley", [[1, 1], [1, 1]], [-2, -2]),
        case("one variable", [[2]], [-6], bounds=([0], [2])),
        case("infeasible", [[1, 0], [0, 1]], [0, 0], [[1, 1]], [-1]),
        case("infeasible box and equality", [[1, 0], [0, 1]], [0, 0], a_eq=[[1, 1]], b_eq=[5], bounds=([0, 0], [1, 1])),
        case("unbounded along a flat direction", [[1, 0], [0, 0]], [0, -1]),
        case("unbounded linear program", [[0, 0], [0, 0]], [-1, -1]),
    ] + degenerate()


def degenerate():
    """Drawn programs whose start sits on more constraints than variables, some equal bounds among them."""
    return [
        case(
            "degenerate start, a fixed variable",
            [[4, 4, -6, -4, 2], [4, 4, -6, -4, 2], [-6, -6, 9, 6, -3], [-4, -4, 6, 4, -2], [2, 2, -3, -2, 1]],
            [-3, 2, 1, -1, 5],
            [[-1, -4, 3, -2, 4], [-3, 3, -3, 2, -5], [-2, -2, -1, 2, -5]],
            [-5, -3, -15],
            [[0, -3, 2, -3, 5]],
            [-1],
            ([2, 1, -2, 2, 1], [4, 4, -2, 3, 4]),
        ),
        case(
            "degenerate start, a box and a row holding the same variable",
            [[26, 20, 7], [20, 50, -5], [7, -5, 5]],
            [1, 4, -5],
            [[-4, 4, -4], [1, 2, 0], [2, 1, 5], [-5, -2, -4]],
            [-19, 8, 24, -29],
            [[-3, -1, 0]],
            [-10],
            ([3, 0, 2], [3, 2, 4]),
        ),
        case(
            "a single feasible point, met by every row",
            [[34, -31, 26], [-31, 29, -24], [26, -24, 20]],
            [4, -3, -4],
            [[1, 2, -3], [0, -5, 4], [5, -2, 4], [-4, -3, 3]],
            [7, -8, -8, -6],
            [[2, 5, 0], [-4, 5, -3]],
            [0, 6],
            ([0, 0, -3], [0, 2, -1]),
        ),
    ]


def small(shape):
    return rng.integers(-5, 6, size=shape).astype(float)


def drawn_rows(point, count, equality):
    """Rows the point meets: at equality, or for inequalities about a third at equality and the rest with slack."""
    a = small((count, len(point)))
    b = a @ point
    if not equality:
        b = b + np.where(rng.random(count) < 1 / 3, 0.0, rng.integers(1, 4, size=count))
    return a, b


def drawn_bounds(point):
    """Per variable a box around the point: none, a lower, an upper, or both; None for the default when the point allows."""
    if all(point >= 0) and rng.random() < 0.3:
        return None
    lower, upper = [], []
    for value in point:
        kind = rng.integers(4)
        lower.append(value - float(rng.integers(0, 3)) if kind in (1, 3) else -np.inf)
        upper.append(value + float(rng.integers(0, 3)) if kind in (2, 3) else np.inf)
    return lower, upper


def generated(count, definite):
    cases = []
    while len(cases) < count:
        n = int(rng.integers(1, MAX_VARIABLES + 1))
        depth = n if definite else int(rng.integers(0, n))
        b_factor = small((depth, n))
        q = b_factor.T @ b_factor + (np.eye(n) if definite else 0)
        point = rng.integers(-2, 4, size=n).astype(float)
        a_ub, b_ub = drawn_rows(point, int(rng.integers(0, MAX_INEQUALITIES + 1)), False)
        a_eq, b_eq = drawn_rows(point, int(rng.integers(0, min(n, MAX_EQUALITIES) + 1)), True)
        entry = case(f"{'definite' if definite else 'semidefinite'} {len(cases)}", q, small(n), a_ub, b_ub, a_eq, b_eq, drawn_bounds(point))
        cases.append(entry)
    return cases


def main():
    cases = hand_written() + generated(DEFINITE, True) + generated(SEMIDEFINITE, False)
    source = "cvxpy 1.9.4 (Clarabel), numpy 2.5.5"
    OUT.write_text(json.dumps({"source": source, "seed": SEED, "cases": cases}, indent=1) + "\n")
    statuses = {status: sum(each["status"] == status for each in cases) for status in {each["status"] for each in cases}}
    print(f"wrote {len(cases)} cases to {OUT}: {statuses}")


main()
