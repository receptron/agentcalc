# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Reference answers for MINIMIZE and MAXIMIZE with LAMBDA constraints (g_ub, g_eq), from scipy 1.18.1's SLSQP.

Writes tests/engine/fixtures/minimize-nonlinear-reference.json, which tests/engine/test_minimizeNonlinearConstraints.ts
compares the engine against, in the shape of minimize-constraints-reference.json:
- "x_best"/"fun_best": scipy at the tightest ftol it succeeds at; "x_default"/"fun_default" are scipy's answer at its
  default options. Each coordinate of the engine's x, and its f, must land within the default run's distance from the
  tight run plus the tests' scaled slack. Where no tight run reports
  success, the default run's x stands for both; where the default run fails too (scipy stops on its line search at
  the minimum, status 8), a case must give the minimum known in closed form ("known") and the default is checked
  against it. Where a LAMBDA row repeats another up to its differences'
  rounding, scipy can stop on a false minimum; the engine is held to that same stop.
- "infeasible": no point meets the constraints (proved beside each case below), and the engine must answer #N/A.
- "engine_error"/"reason": the engine answers that error instead, for the reason given, scipy's answer kept beside it.
Each formula's LAMBDAs are the same functions as the Python ones beside them. The engine reads g_ub(x) <= 0; scipy's
"ineq" is fun(x) >= 0, so it is given -g_ub(x).
Regenerate with:  uv run tests/tools/generate_minimize_nonlinear_reference.py
on an x86_64 Python (under Rosetta on Apple Silicon) with the macOS 14 x86_64 wheels of NumPy 2.5.5 and SciPy 1.18.1,
which link Accelerate (`scipy.show_config()` names it): scipy's native arm64 build stops one of these cases on its line
search (status 8) where this build converges, and the macOS 10.15 x86_64 wheels, which link OpenBLAS, do too; the
fixture and the scipy statuses the engine suite cites hold the Accelerate build's answers. Then format the fixture,
as format:check covers it:  yarn prettier --write tests/engine/fixtures/minimize-nonlinear-reference.json
"""

import json
import math
from pathlib import Path

import numpy as np
from scipy.optimize import minimize

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "minimize-nonlinear-reference.json"
TIGHT_FTOLS = [1e-15, 1e-14, 1e-13, 1e-12]
MAX_ITERATIONS = 10000
# How close scipy's x must sit to a minimum known in closed form.
KNOWN_TOLERANCE = 1e-6


def rosen(p):
    return sum(100 * (p[i + 1] - p[i] ** 2) ** 2 + (1 - p[i]) ** 2 for i in range(len(p) - 1))


def at_most_zero(g):
    """g(x) <= 0 as scipy's ineq -g(x) >= 0."""
    return {"type": "ineq", "fun": lambda p: -np.asarray(g(p), float)}


def equal_zero(g):
    return {"type": "eq", "fun": lambda p: np.asarray(g(p), float)}


def linear(a, b):
    """A.x <= b as scipy's ineq b - A.x >= 0."""
    a, b = np.array(a, float), np.array(b, float)
    return {"type": "ineq", "fun": lambda p: b - a @ p}


def linear_eq(a, b):
    a, b = np.array(a, float), np.array(b, float)
    return {"type": "eq", "fun": lambda p: a @ p - b}


SQUARES = lambda p: float(np.sum(np.square(p)))  # noqa: E731
CIRCLE = lambda p: p[0] ** 2 + p[1] ** 2 - 1  # noqa: E731

# (formula, objective, start, bounds or None, constraints, sense, known x or None); sense -1
# is MAXIMIZE.
CASES = [
    (
        "=MINIMIZE(LAMBDA(p, INDEX(p,1)+INDEX(p,2)), {0.5,0}, , , , , , , , LAMBDA(p, SUMSQ(p)-1))",
        lambda p: p[0] + p[1],
        [0.5, 0],
        None,
        [at_most_zero(CIRCLE)],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p, INDEX(p,1)+2*INDEX(p,2)), {1,0}, , , , , , , , , LAMBDA(p, SUMSQ(p)-1))",
        lambda p: p[0] + 2 * p[1],
        [1, 0],
        None,
        [equal_zero(CIRCLE)],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p, 100*(INDEX(p,2)-INDEX(p,1)^2)^2+(1-INDEX(p,1))^2), {0,0}, , , , , , , , LAMBDA(p, SUMSQ(p)-1))",
        rosen,
        [0, 0],
        None,
        [at_most_zero(CIRCLE)],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p, INDEX(p,1)*INDEX(p,4)*(INDEX(p,1)+INDEX(p,2)+INDEX(p,3))+INDEX(p,3)), {1,5,5,1}, 1, 5, , , , , ,"
        " LAMBDA(p, 25-PRODUCT(p)), LAMBDA(p, SUMSQ(p)-40))",
        lambda p: p[0] * p[3] * (p[0] + p[1] + p[2]) + p[2],
        [1, 5, 5, 1],
        [(1, 5)] * 4,
        [at_most_zero(lambda p: 25 - p[0] * p[1] * p[2] * p[3]), equal_zero(lambda p: p[0] ** 2 + p[1] ** 2 + p[2] ** 2 + p[3] ** 2 - 40)],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p, EXP(INDEX(p,1))+EXP(-INDEX(p,2))), {0,0}, , , , , , , , LAMBDA(p, HSTACK(INDEX(p,1)^2-INDEX(p,2), INDEX(p,2)-2)))",
        lambda p: math.exp(p[0]) + math.exp(-p[1]),
        [0, 0],
        None,
        [at_most_zero(lambda p: [p[0] ** 2 - p[1], p[1] - 2])],
        1,
        None,
    ),
    (
        "=MAXIMIZE(LAMBDA(p, INDEX(p,1)*INDEX(p,2)), {0.5,0.25}, 0, , , , , , , LAMBDA(p, SUMSQ(p)-2))",
        lambda p: p[0] * p[1],
        [0.5, 0.25],
        [(0, None)] * 2,
        [at_most_zero(lambda p: p[0] ** 2 + p[1] ** 2 - 2)],
        -1,
        None,
    ),
    # A redundant inequality beside an equality: the two linearisations are twins to difference accuracy.
    (
        "=MINIMIZE(LAMBDA(p,SUMSQ(p)),{1,0},,,,,,{1,1},1,LAMBDA(p,1-SUM(p)))",
        SQUARES,
        [1, 0],
        None,
        [linear_eq([[1, 1]], [1]), at_most_zero(lambda p: 1 - (p[0] + p[1]))],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,SUMSQ(p)),{3,0},,,,,,{1,1},1,LAMBDA(p,1-SUM(p)))",
        SQUARES,
        [3, 0],
        None,
        [linear_eq([[1, 1]], [1]), at_most_zero(lambda p: 1 - (p[0] + p[1]))],
        1,
        None,
    ),
    # A fixed coordinate: the exact row keeps its coefficient there, the differenced one has 0.
    (
        "=MINIMIZE(LAMBDA(p,SUMSQ(p)),{2,-1,0},{-5,-5,0},{5,5,0},,,,{1,1,1},1,,LAMBDA(p,SUM(p)-1))",
        SQUARES,
        [2, -1, 0],
        [(-5, 5), (-5, 5), (0, 0)],
        [linear_eq([[1, 1, 1]], [1]), equal_zero(lambda p: p[0] + p[1] + p[2] - 1)],
        1,
        [0.5, 0.5, 0],
    ),
    # Twins whose differences disagree in their rounding: (1 + x1^2) scales the row by a factor its difference along
    # x1 rounds differently from its difference along x2. scipy stops at the start, and so does the engine.
    (
        "=MINIMIZE(LAMBDA(p,SUMSQ(p)),{1,0},,,,,,{1,1},1,LAMBDA(p,(1-SUM(p))*(1+INDEX(p,1)^2)))",
        SQUARES,
        [1, 0],
        None,
        [linear_eq([[1, 1]], [1]), at_most_zero(lambda p: (1 - (p[0] + p[1])) * (1 + p[0] ** 2))],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,SUMSQ(p)),{3,0},,,,,,{1,1},1,LAMBDA(p,(1-SUM(p))*(1+INDEX(p,1)^2)))",
        SQUARES,
        [3, 0],
        None,
        [linear_eq([[1, 1]], [1]), at_most_zero(lambda p: (1 - (p[0] + p[1])) * (1 + p[0] ** 2))],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,SUMSQ(p)),{2,-1,0},{-5,-5,0},{5,5,0},,,,{1,1,1},1,,LAMBDA(p,(SUM(p)-1)*(1+INDEX(p,1)^2)))",
        SQUARES,
        [2, -1, 0],
        [(-5, 5), (-5, 5), (0, 0)],
        [linear_eq([[1, 1, 1]], [1]), equal_zero(lambda p: (p[0] + p[1] + p[2] - 1) * (1 + p[0] ** 2))],
        1,
        None,
    ),
    # A row with a small slope of its own beside an equality: it must be kept, however small its slope, and however
    # another coordinate dilutes it.
    (
        "=MINIMIZE(LAMBDA(p,(INDEX(p,2)-1)^2),{0,0},,,,,,{1,0},0,LAMBDA(p,INDEX(p,1)+2^(-30)*INDEX(p,2)))",
        lambda p: (p[1] - 1) ** 2,
        [0, 0],
        None,
        [linear_eq([[1, 0]], [0]), at_most_zero(lambda p: p[0] + 2 ** -30 * p[1])],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,(INDEX(p,2)-0.01)^2),{0,0,0},{-1,-1,0},,,,,{1,0,0},0,LAMBDA(p,INDEX(p,1)+2^(-24)*INDEX(p,2)+1000*INDEX(p,3)^2))",
        lambda p: (p[1] - 0.01) ** 2,
        [0, 0, 0],
        [(-1, None), (-1, None), (0, None)],
        [linear_eq([[1, 0, 0]], [0]), at_most_zero(lambda p: p[0] + 2 ** -24 * p[1] + 1000 * p[2] ** 2)],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,(INDEX(p,2)-0.01)^2),{0,0},,,,,,{1,0},0,LAMBDA(p,INDEX(p,1)+2^(-24)*INDEX(p,2)))",
        lambda p: (p[1] - 0.01) ** 2,
        [0, 0],
        None,
        [linear_eq([[1, 0]], [0]), at_most_zero(lambda p: p[0] + 2 ** -24 * p[1])],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,(INDEX(p,2)-1)^2),{0,0},,,,,,{1,0},0,LAMBDA(p,INDEX(p,1)+2^(-24)*INDEX(p,2)))",
        lambda p: (p[1] - 1) ** 2,
        [0, 0],
        None,
        [linear_eq([[1, 0]], [0]), at_most_zero(lambda p: p[0] + 2 ** -24 * p[1])],
        1,
        None,
    ),
    # A twin of an equality that two opposite linear inequalities make, in either order.
    (
        "=MINIMIZE(LAMBDA(p,SUMSQ(p)),{1,0},,,,{1,1;-1,-1},{1;-1},,,LAMBDA(p,(1-SUM(p))*(1+INDEX(p,1)^2)))",
        SQUARES,
        [1, 0],
        None,
        [linear([[1, 1], [-1, -1]], [1, -1]), at_most_zero(lambda p: (1 - (p[0] + p[1])) * (1 + p[0] ** 2))],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,SUMSQ(p)),{1,0},,,,{-1,-1;1,1},{-1;1},,,LAMBDA(p,(1-SUM(p))*(1+INDEX(p,1)^2)))",
        SQUARES,
        [1, 0],
        None,
        [linear([[-1, -1], [1, 1]], [-1, 1]), at_most_zero(lambda p: (1 - (p[0] + p[1])) * (1 + p[0] ** 2))],
        1,
        None,
    ),
    # A twin whose differences disagree beyond a forward difference's rounding (a steep factor along x1).
    (
        "=MINIMIZE(LAMBDA(p,SUMSQ(p)),{1,0},,,,,,{1,1},1,LAMBDA(p,(1-SUM(p))*EXP(20*(INDEX(p,1)-1))))",
        SQUARES,
        [1, 0],
        None,
        [linear_eq([[1, 1]], [1]), at_most_zero(lambda p: (1 - (p[0] + p[1])) * math.exp(20 * (p[0] - 1)))],
        1,
        None,
    ),
    # A zero derivative at a bound, where scipy's first step lowers the miss only a little.
    (
        "=MINIMIZE(LAMBDA(p,(p-0.01)^2),0,0,2,,,,,,LAMBDA(p,1-p^3))",
        lambda p: (p[0] - 0.01) ** 2,
        [0],
        [(0, 2)],
        [at_most_zero(lambda p: 1 - p[0] ** 3)],
        1,
        None,
    ),
    # A zero derivative at a bound, which a one-sided difference cannot resolve; scipy's augmented step follows f to 2.
    (
        "=MINIMIZE(LAMBDA(p,(p-2)^2),0,0,2,,,,,,LAMBDA(p,1-p^3))",
        lambda p: (p[0] - 2) ** 2,
        [0],
        [(0, 2)],
        [at_most_zero(lambda p: 1 - p[0] ** 3)],
        1,
        None,
    ),
    # Twin LAMBDA inequalities, active together on the circle.
    (
        "=MINIMIZE(LAMBDA(p,SUMSQ(p-{2,2})),{0,0},,,,,,,,LAMBDA(p,HSTACK(SUMSQ(p)-1,SUMSQ(p)-1)))",
        lambda p: (p[0] - 2) ** 2 + (p[1] - 2) ** 2,
        [0, 0],
        None,
        [at_most_zero(lambda p: [CIRCLE(p), CIRCLE(p)])],
        1,
        None,
    ),
    # A LAMBDA inequality that repeats the box side x rests on.
    (
        "=MINIMIZE(LAMBDA(p,SUMSQ(p-{-1,3})),{0,1},0,,,,,,,LAMBDA(p,-INDEX(p,1)))",
        lambda p: (p[0] + 1) ** 2 + (p[1] - 3) ** 2,
        [0, 1],
        [(0, None), (0, None)],
        [at_most_zero(lambda p: -p[0])],
        1,
        None,
    ),
    # A row whose slope is small beside its large value, but real: it must be kept.
    (
        "=MINIMIZE(LAMBDA(p,-p/2048),0,0,33554432,,,,,,LAMBDA(p,16777216-p))",
        lambda p: -p[0] / 2048,
        [0],
        [(0, 33554432)],
        [at_most_zero(lambda p: 16777216 - p[0])],
        1,
        None,
    ),
    # A row with no slope at the start, on whose either side it is met; scipy follows f (ENGINE_ERRORS).
    (
        "=MINIMIZE(LAMBDA(p,(p+2)^2),0,-3,3,,,,,,LAMBDA(p,0.01*(1-p^2)))",
        lambda p: (p[0] + 2) ** 2,
        [0],
        [(-3, 3)],
        [at_most_zero(lambda p: 0.01 * (1 - p[0] ** 2))],
        1,
        None,
    ),
    # A row with only a differenced slope at the start where f's step leads away from it; scipy reaches it (ENGINE_ERRORS).
    (
        "=MINIMIZE(LAMBDA(p,(p+0.01)^2),0,-0.5,3,,,,,,LAMBDA(p,10*(1-p^2)))",
        lambda p: (p[0] + 0.01) ** 2,
        [0],
        [(-0.5, 3)],
        [at_most_zero(lambda p: 10 * (1 - p[0] ** 2))],
        1,
        None,
    ),
    # A row with no slope at the start and f falling to the bound; scipy goes on to the bound.
    (
        "=MINIMIZE(LAMBDA(p,-0.0003*p),0,0,1000,,,,,,LAMBDA(p,1-p^2))",
        lambda p: -0.0003 * p[0],
        [0],
        [(0, 1000)],
        [at_most_zero(lambda p: 1 - p[0] ** 2)],
        1,
        None,
    ),
    # A row with no slope at the start where scipy's full step meets the row but raises f, so it backs off.
    (
        "=MINIMIZE(LAMBDA(p,(p-2)^2+3000*p^2*(3-p)-10000*(p*(2-p))^2),0,0,2,,,,,,LAMBDA(p,1-p^3))",
        lambda p: (p[0] - 2) ** 2 + 3000 * p[0] ** 2 * (3 - p[0]) - 10000 * (p[0] * (2 - p[0])) ** 2,
        [0],
        [(0, 2)],
        [at_most_zero(lambda p: 1 - p[0] ** 3)],
        1,
        None,
    ),
    # A slope whose square underflows is still a slope.
    (
        "=MINIMIZE(LAMBDA(p,(p-2)^2),1,0,3,,,,,,LAMBDA(p,1E-180*(p-1)))",
        lambda p: (p[0] - 2) ** 2,
        [1],
        [(0, 3)],
        [at_most_zero(lambda p: 1e-180 * (p[0] - 1))],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,(p+2)^2),0,-3,0.5,,,,,,LAMBDA(p,0.01*(1-p^2)))",
        lambda p: (p[0] + 2) ** 2,
        [0],
        [(-3, 0.5)],
        [at_most_zero(lambda p: 0.01 * (1 - p[0] ** 2))],
        1,
        None,
    ),
    # Rows whose linearisation at the start the box or the step misses, by a little or wholly: scipy's lsq finds them
    # inconsistent and takes its augmented step, which reaches the minimum.
    (
        "=MINIMIZE(LAMBDA(p,0.1*p/(1+10*p)),0,0,2,,,,,,LAMBDA(p,1-1000*p^2))",
        lambda p: 0.1 * p[0] / (1 + 10 * p[0]),
        [0],
        [(0, 2)],
        [at_most_zero(lambda p: 1 - 1000 * p[0] ** 2)],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,0.1*p/(1+10*p)),0,0,2,,,,,,LAMBDA(p,1E-10*(1-1000*p^2)))",
        lambda p: 0.1 * p[0] / (1 + 10 * p[0]),
        [0],
        [(0, 2)],
        [at_most_zero(lambda p: 1e-10 * (1 - 1000 * p[0] ** 2))],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,0.25*(p-0.25)^2),0,0,0.5,,,,,,LAMBDA(p,1-1.999999*p-p^2))",
        lambda p: 0.25 * (p[0] - 0.25) ** 2,
        [0],
        [(0, 0.5)],
        [at_most_zero(lambda p: 1 - 1.999999 * p[0] - p[0] ** 2)],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,0.25*(p-0.5)^2),0,0,1,,,,,,LAMBDA(p,1.0000000001-p-p^4))",
        lambda p: 0.25 * (p[0] - 0.5) ** 2,
        [0],
        [(0, 1)],
        [at_most_zero(lambda p: 1.0000000001 - p[0] - p[0] ** 4)],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,0.25*(p-0.5)^2),0,0,1,,,,,,LAMBDA(p,(1.0000000001-p-p^4)/1024))",
        lambda p: 0.25 * (p[0] - 0.5) ** 2,
        [0],
        [(0, 1)],
        [at_most_zero(lambda p: (1.0000000001 - p[0] - p[0] ** 4) / 1024)],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,0.25*(p-0.5)^2),0,0,1,,,,,,LAMBDA(p,1.0000000000004-p-p^4))",
        lambda p: 0.25 * (p[0] - 0.5) ** 2,
        [0],
        [(0, 1)],
        [at_most_zero(lambda p: 1.0000000000004 - p[0] - p[0] ** 4)],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,p),0.1,0,3,,,,,,LAMBDA(p,1-p^2))",
        lambda p: p[0],
        [0.1],
        [(0, 3)],
        [at_most_zero(lambda p: 1 - p[0] ** 2)],
        1,
        None,
    ),
    (
        "=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0.2},0,2,,,,,,LAMBDA(p,1-SUMSQ(p)))",
        SQUARES,
        [0.2],
        [(0, 2)],
        [at_most_zero(lambda p: 1 - p[0] ** 2)],
        1,
        None,
    ),
    *(
        (
            "=MINIMIZE(LAMBDA(p,-INDEX(p,3)/2048),{0,0,0},0,{999999.999999,2000000,1},,,,,,,LAMBDA(p,HSTACK(IF(INDEX(p,2)>500000,"
            f"INDEX(p,1)-999999.999999,{factor}*(INDEX(p,1)-INDEX(p,2))),INDEX(p,2)-1000000)))",
            lambda p: -p[2] / 2048,
            [0, 0, 0],
            [(0, 999999.999999), (0, 2000000), (0, 1)],
            [equal_zero(lambda p, scale=scale: [p[0] - 999999.999999 if p[1] > 500000 else scale * (p[0] - p[1]), p[1] - 1000000])],
            1,
            None,
        )
        for factor, scale in (("1E302", 1e302), ("1", 1.0))
    ),
    # A LAMBDA equality as many as the free coordinates: scipy's lsei solves it alone, bounds skipped, and lsq clips the
    # step into the box.
    (
        "=MINIMIZE(LAMBDA(p,3000*p),0.1,0,2,,,,,,,LAMBDA(p,1-p^2))",
        lambda p: 3000 * p[0],
        [0.1],
        [(0, 2)],
        [equal_zero(lambda p: 1 - p[0] ** 2)],
        1,
        None,
    ),
]

# (formula, start, total violation): constraints no point meets. The Nelder-Mead run of the least total violation is a
# sanity check only; each case's proof is beside it.
INFEASIBLE = [
    # On the unit disc x + y ≤ √2 < 3, so SUMSQ(p) ≤ 1 and x + y ≥ 3 never hold together.
    (
        "=MINIMIZE(LAMBDA(p, SUMSQ(p)), {0,0}, , , , , , , , LAMBDA(p, HSTACK(SUMSQ(p)-1, 3-INDEX(p,1)-INDEX(p,2))))",
        [0, 0],
        lambda p: max(p[0] ** 2 + p[1] ** 2 - 1, 0) + max(3 - p[0] - p[1], 0),
    ),
    # SUMSQ(p) + 1 ≥ 1, so it is never 0.
    (
        "=MINIMIZE(LAMBDA(p, SUMSQ(p)), {1,1}, , , , , , , , , LAMBDA(p, SUMSQ(p)+1))",
        [1, 1],
        lambda p: abs(p[0] ** 2 + p[1] ** 2 + 1),
    ),
]
LEAST_VIOLATION = 0.1

# Cases the engine answers with an error, scipy's answer kept beside it.
FLAT_ROW = (
    "#NUM!",
    "the violated row's differenced slope at the start is so small beside its value that the exact augmented step is "
    "d = 0 with delta = 1, so the penalty has no descent and the search stops unconverged short of the row (the "
    "rows alone could be approached, so f, not the rows, stopped it, which is no proof they cannot be met); scipy's own "
    "solve misses its row by a rounding, which gives it a descent, and moves on",
)
ENGINE_ERRORS = {
    "=MINIMIZE(LAMBDA(p,(p+2)^2),0,-3,3,,,,,,LAMBDA(p,0.01*(1-p^2)))": FLAT_ROW,
    "=MINIMIZE(LAMBDA(p,(p+2)^2),0,-3,0.5,,,,,,LAMBDA(p,0.01*(1-p^2)))": FLAT_ROW,
    "=MINIMIZE(LAMBDA(p,(p+0.01)^2),0,-0.5,3,,,,,,LAMBDA(p,10*(1-p^2)))": FLAT_ROW,
    "=MINIMIZE(LAMBDA(p, SUMSQ(p)), {1,1}, , , , , , , , , LAMBDA(p, SUMSQ(p)+1))": (
        "#NUM!",
        "no point meets the equality and its linearisation stays meetable, so the search runs out unconverged; scipy "
        "stops with its own error (status 6)",
    ),
    "=MINIMIZE(LAMBDA(p,SUMSQ(p)),{2,-1,0},{-5,-5,0},{5,5,0},,,,{1,1,1},1,,LAMBDA(p,SUM(p)-1))": (
        "#NUM!",
        "the exact linear equality and the differenced LAMBDA equality coincide on the free coordinates, so their RQ "
        "diagonal is within its rounding band (scipy's status 6 test, widened), though scipy reaches the minimum",
    ),
}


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
    return with_engine_error({"formula": formula, "infeasible": True})


def with_engine_error(entry):
    if entry["formula"] not in ENGINE_ERRORS:
        return entry
    error, reason = ENGINE_ERRORS[entry["formula"]]
    return {**entry, "engine_error": error, "reason": reason}


def tightest(objective, start, bounds, constraints, sense, size):
    runs = (solved(objective, start, bounds, constraints, sense, {"ftol": ftol * size, "maxiter": MAX_ITERATIONS}) for ftol in TIGHT_FTOLS)
    return next((run for run in runs if run.success), None)


def case(formula, objective, start, bounds, constraints, sense, known):
    default = solved(objective, start, bounds, constraints, sense, {})
    if known is None:
        assert default.success, (formula, default.message)
    else:
        assert np.max(np.abs(default.x - np.array(known, float))) < KNOWN_TOLERANCE, (formula, default.x)
    tight = tightest(objective, start, bounds, constraints, sense, max(1.0, abs(float(default.fun)))) or default
    return with_engine_error({
        "formula": formula,
        "infeasible": False,
        "x_best": tight.x.tolist(),
        "fun_best": sense * float(tight.fun),
        "x_default": default.x.tolist(),
        "fun_default": sense * float(default.fun),
    })


def main():
    cases = [case(*entry) for entry in CASES] + [infeasible_case(*entry) for entry in INFEASIBLE]
    OUT.write_text(json.dumps({"scipy": "1.18.1", "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
