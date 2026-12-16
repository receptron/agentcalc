# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Reference answers for MINIMIZE and MAXIMIZE with constraints, from scipy 1.18.1's SLSQP.

Writes tests/engine/fixtures/minimize-constraints-reference.json, which tests/engine/test_minimizeConstraints.ts
compares the engine against:
- "x_best"/"fun_best": scipy.optimize.minimize(method="SLSQP") at the tightest ftol it succeeds at, where the engine's x must land
  within the tests' tolerance; "x_default"/"fun_default" are scipy's answer at its default options, which the engine
  must match or improve on toward x_best.
- "infeasible": no point meets the constraints (shown by the least violation, see INFEASIBLE), and the engine must answer #N/A.
Each formula's LAMBDA is the same function as the Python one beside it. The engine reads A_ub.x <= b_ub; scipy's
"ineq" is fun(x) >= 0, so it is given b_ub - A_ub.x.
Every feasible case has one constrained minimum in reach of the start, so the location is well defined.
Regenerate with:  uv run tests/tools/generate_minimize_constraints_reference.py
"""

import json
import math
from pathlib import Path

import numpy as np
from scipy.optimize import minimize

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "minimize-constraints-reference.json"
# Tightest first, each a share of max(1, |f|) since SLSQP's ftol is absolute: SLSQP can stop on its line search
# when ftol is below what the rounding of f allows.
TIGHT_FTOLS = [1e-15, 1e-14, 1e-13, 1e-12]
MAX_ITERATIONS = 10000


def rosen(p):
    return sum(100 * (p[i + 1] - p[i] ** 2) ** 2 + (1 - p[i]) ** 2 for i in range(len(p) - 1))


def linear(a, b):
    """A.x <= b as scipy's ineq b - A.x >= 0."""
    a, b = np.array(a, float), np.array(b, float)
    return {"type": "ineq", "fun": lambda p: b - a @ p}


def linear_eq(a, b):
    a, b = np.array(a, float), np.array(b, float)
    return {"type": "eq", "fun": lambda p: a @ p - b}


# (formula, objective, start, bounds or None, constraints, sense); sense -1 is MAXIMIZE.
CASES = [
    (
        "=MINIMIZE(LAMBDA(p, (INDEX(p,1)-1)^2+(INDEX(p,2)-2.5)^2), {2,0}, 0, , , {-1,2;1,2;1,-2}, {2;6;2})",
        lambda p: (p[0] - 1) ** 2 + (p[1] - 2.5) ** 2,
        [2, 0],
        [(0, None), (0, None)],
        [linear([[-1, 2], [1, 2], [1, -2]], [2, 6, 2])],
        1,
    ),
    (
        "=MINIMIZE(LAMBDA(p, SUMSQ(p)), {3,-1}, , , , , , {1,1}, 1)",
        lambda p: p[0] ** 2 + p[1] ** 2,
        [3, -1],
        None,
        [linear_eq([[1, 1]], [1])],
        1,
    ),
    (
        "=MINIMIZE(LAMBDA(p, INDEX(p,1)^4+INDEX(p,2)^2), {2,0}, , , , , , {1,1}, 1)",
        lambda p: p[0] ** 4 + p[1] ** 2,
        [2, 0],
        None,
        [linear_eq([[1, 1]], [1])],
        1,
    ),
    (
        "=MINIMIZE(LAMBDA(p, 100*(INDEX(p,2)-INDEX(p,1)^2)^2+(1-INDEX(p,1))^2), {0,0}, , , , {1,2}, 1)",
        rosen,
        [0, 0],
        None,
        [linear([[1, 2]], [1])],
        1,
    ),
    (
        "=MAXIMIZE(LAMBDA(p, INDEX(p,1)*INDEX(p,2)*INDEX(p,3)), {10,10,10}, 0, 42, , {1,2,2}, 72)",
        lambda p: p[0] * p[1] * p[2],
        [10, 10, 10],
        [(0, 42)] * 3,
        [linear([[1, 2, 2]], [72])],
        -1,
    ),
    (
        "=MINIMIZE(LAMBDA(p, SUMSQ(p-{1;2;3})), {0;0;0}, , {9;9;1.5}, , {1,-1,0}, 0, {1,1,1}, 3)",
        lambda p: (p[0] - 1) ** 2 + (p[1] - 2) ** 2 + (p[2] - 3) ** 2,
        [0, 0, 0],
        [(None, 9), (None, 9), (None, 1.5)],
        [linear([[1, -1, 0]], [0]), linear_eq([[1, 1, 1]], [3])],
        1,
    ),
    (
        "=MINIMIZE(LAMBDA(p, EXP(INDEX(p,1))+EXP(-INDEX(p,2))), {0,0}, , , , {-1,1}, 2)",
        lambda p: math.exp(p[0]) + math.exp(-p[1]),
        [0, 0],
        None,
        [linear([[-1, 1]], [2])],
        1,
    ),
    (
        "=MINIMIZE(LAMBDA(p, (INDEX(p,1)-3)^2+(INDEX(p,2)+1)^2), {0,0}, , , \"slsqp\")",
        lambda p: (p[0] - 3) ** 2 + (p[1] + 1) ** 2,
        [0, 0],
        None,
        [],
        1,
    ),
]

# (formula, start, total violation): constraints no point meets. scipy's SLSQP does not report them as status 4
# (it stops on its line search, status 8), so infeasibility is shown here instead: the least total violation,
# found by Nelder-Mead, stays clearly above 0.
INFEASIBLE = [
    (
        "=MINIMIZE(LAMBDA(p, SUMSQ(p)), {0.5}, , , , {1;-1}, {0;-1})",
        [0.5],
        lambda p: max(p[0], 0) + max(1 - p[0], 0),
    ),
    (
        "=MINIMIZE(LAMBDA(p, SUMSQ(p)), {0,0}, , , , {1,1;-1,-1}, {1;-3})",
        [0, 0],
        lambda p: max(p[0] + p[1] - 1, 0) + max(3 - p[0] - p[1], 0),
    ),
    (
        "=MINIMIZE(LAMBDA(p, SUMSQ(p)), {1,1}, 0, , , , , {1,1}, -1)",
        [1, 1],
        lambda p: max(-p[0], 0) + max(-p[1], 0) + abs(p[0] + p[1] + 1),
    ),
]
LEAST_VIOLATION = 0.1


def solved(objective, start, bounds, constraints, sense, options):
    return minimize(
        lambda p: sense * objective(p),
        np.array(start, float),
        method="SLSQP",
        bounds=bounds,
        constraints=constraints,
        options=options,
    )


def infeasible_case(formula, start, violation):
    least = minimize(violation, np.array(start, float), method="Nelder-Mead", options={"xatol": 1e-12, "fatol": 1e-14})
    assert least.fun > LEAST_VIOLATION, (formula, least.fun)
    return {"formula": formula, "infeasible": True}


def case(formula, objective, start, bounds, constraints, sense):
    default = solved(objective, start, bounds, constraints, sense, {})
    assert default.success, (formula, default.message)
    size = max(1.0, abs(float(default.fun)))
    runs = (solved(objective, start, bounds, constraints, sense, {"ftol": ftol * size, "maxiter": MAX_ITERATIONS}) for ftol in TIGHT_FTOLS)
    tight = next((run for run in runs if run.success), None)
    assert tight is not None, formula
    return {
        "formula": formula,
        "infeasible": False,
        "column": ";" in formula.split("}")[0],
        "x_best": tight.x.tolist(),
        "fun_best": sense * float(tight.fun),
        "x_default": default.x.tolist(),
        "fun_default": sense * float(default.fun),
    }


def main():
    cases = [case(*entry) for entry in CASES] + [infeasible_case(*entry) for entry in INFEASIBLE]
    OUT.write_text(json.dumps({"scipy": "1.18.1", "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
