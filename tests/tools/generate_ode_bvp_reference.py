# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference answers for ODE.BVP, from scipy.integrate.solve_bvp 1.18.1.

Writes tests/engine/fixtures/ode-bvp-reference.json, which tests/engine/test_odeBvp.ts compares the engine
against. Each case is a formula and solve_bvp's answer to the same problem: the rows x, y₁, …, yₙ of its
solution's spline (sol.sol) at each point of the given mesh, or `rows: null` where solve_bvp fails (success
False), with its tolerance. Each formula's LAMBDAs are the same functions as the Python ones beside them; y, ya
and yb reach a LAMBDA as one row.
Regenerate with:  uv run tests/tools/generate_ode_bvp_reference.py && yarn prettier --write tests/engine/fixtures/ode-bvp-reference.json
"""

import json
import math
from pathlib import Path

import numpy as np
from scipy.integrate import solve_bvp

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "ode-bvp-reference.json"

SWAP = "HSTACK(INDEX(y, 2), -INDEX(y, 1))"
BRATU = "HSTACK(INDEX(y, 2), -EXP(INDEX(y, 1)))"
LAYER = "HSTACK(INDEX(y, 2), 100*INDEX(y, 1))"
HEAT = "HSTACK(INDEX(y, 2), -1 - 0.5*INDEX(y, 1))"
SPRING = "HSTACK(INDEX(y, 2), -4*INDEX(y, 1))"
PENDULUM = "HSTACK(INDEX(y, 2), -SIN(INDEX(y, 1)))"


def mesh(start, stop, count):
    return [start + (stop - start) * k / (count - 1) for k in range(count)]


def swap(x, y):
    return [y[1], -y[0]]


def bratu(x, y):
    return [y[1], -math.exp(y[0])]


def layer(x, y):
    return [y[1], 100 * y[0]]


def heat(x, y):
    return [y[1], -1 - 0.5 * y[0]]


def spring(x, y):
    return [y[1], -4 * y[0]]


def pendulum(x, y):
    return [y[1], -math.sin(y[0])]


ENDS_0_1 = ("HSTACK(INDEX(ya, 1), INDEX(yb, 1) - 1)", lambda ya, yb: [ya[0], yb[0] - 1])
ZEROS = ("HSTACK(INDEX(ya, 1), INDEX(yb, 1))", lambda ya, yb: [ya[0], yb[0]])
LAYER_ENDS = ("HSTACK(INDEX(ya, 1) - 1, INDEX(yb, 1))", lambda ya, yb: [ya[0] - 1, yb[0]])
HEAT_ENDS = ("HSTACK(INDEX(ya, 1) - 1, INDEX(yb, 1) - 2)", lambda ya, yb: [ya[0] - 1, yb[0] - 2])
MIXED = ("HSTACK(INDEX(ya, 1) + INDEX(yb, 1) - 1, INDEX(ya, 2))", lambda ya, yb: [ya[0] + yb[0] - 1, ya[1]])
SINGULAR = ("HSTACK(INDEX(ya, 1), 2*INDEX(ya, 1))", lambda ya, yb: [ya[0], 2 * ya[0]])
SWING = ("HSTACK(INDEX(ya, 1), INDEX(yb, 1) - 2)", lambda ya, yb: [ya[0], yb[0] - 2])

# (body, f, bc, x_mesh, guess, tol): guess is one number, a row of components or a row per mesh point; tol is
# positive, or None to leave it out of the formula.
CASES = [
    (SWAP, swap, ENDS_0_1, mesh(0, 1, 11), 0, None),
    (SWAP, swap, ENDS_0_1, mesh(0, 1, 11), 0, 1e-8),
    (BRATU, bratu, ZEROS, mesh(0, 1, 5), 0, None),
    (BRATU, bratu, ZEROS, mesh(0, 1, 5), [3, 0], None),
    (BRATU, bratu, ZEROS, mesh(0, 1, 5), 3, None),
    (BRATU, bratu, ZEROS, mesh(0, 1, 5), [[0, 2], [0.5, 1], [0.8, 0], [0.5, -1], [0, -2]], 1e-6),
    (BRATU, bratu, ZEROS, mesh(0, 1, 5), [[0, 0], [3, 0], [4, 0], [3, 0], [0, 0]], None),
    (LAYER, layer, LAYER_ENDS, mesh(0, 1, 5), 0, 1e-6),
    (LAYER, layer, LAYER_ENDS, mesh(0, 1, 3), [1, -10], None),
    (HEAT, heat, HEAT_ENDS, mesh(0, 2, 6), [1.5, 0.5], 1e-5),
    (SPRING, spring, MIXED, mesh(0, 1, 6), 0, 1e-7),
    (PENDULUM, pendulum, SWING, mesh(0, 2, 9), 0.5, 1e-6),
    (SWAP, swap, SINGULAR, mesh(0, 1, 5), 0, None),
    (LAYER, layer, LAYER_ENDS, mesh(0, 1, 3), 0, 1e-12),
]


def written_column(values):
    return "{" + ";".join(repr(v) for v in values) + "}"


def written_guess(guess):
    if isinstance(guess, (int, float)):
        return repr(guess)
    if isinstance(guess[0], list):
        return "{" + ";".join(", ".join(repr(v) for v in row) for row in guess) + "}"
    return "{" + ", ".join(repr(v) for v in guess) + "}"


def formula_of(body, bc_body, x, guess, tol):
    parts = [f"LAMBDA(x, y, {body})", f"LAMBDA(ya, yb, {bc_body})", written_column(x), written_guess(guess)]
    parts += [repr(tol)] if tol else []
    return "=ODE.BVP(" + ", ".join(parts) + ")"


def guess_array(guess, x, n):
    if isinstance(guess, (int, float)):
        return np.full((n, len(x)), float(guess))
    if isinstance(guess[0], list):
        return np.asarray(guess, dtype=float).T
    return np.tile(np.asarray(guess, dtype=float)[:, None], (1, len(x)))


def case(body, f, bc, x, guess, tol):
    bc_body, bc_f = bc
    y0 = guess_array(guess, x, 2)
    options = {"tol": tol} if tol else {}
    solution = solve_bvp(
        lambda xs, ys: np.asarray([f(xv, ys[:, j]) for j, xv in enumerate(xs)], dtype=float).T,
        lambda ya, yb: np.asarray(bc_f(ya, yb), dtype=float),
        np.asarray(x, dtype=float),
        y0,
        **options,
    )
    rows = [[float(xv), *map(float, solution.sol(xv))] for xv in x] if solution.success else None
    return {"formula": formula_of(body, bc_body, x, guess, tol), "rows": rows, "tol": tol or 1e-3, "nodes": int(solution.x.size)}


OUT.write_text(json.dumps({"cases": [case(*row) for row in CASES]}, indent=1, allow_nan=False) + "\n")
print(f"wrote {len(CASES)} cases to {OUT}")
