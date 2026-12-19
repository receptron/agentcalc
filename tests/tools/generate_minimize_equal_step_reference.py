# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Programs whose subproblem's multipliers are not unique, on which MINIMIZE stops short and scipy 1.18.1 does not.

Writes tests/engine/fixtures/minimize-equal-step-reference.json, which tests/engine/test_minimizeEqualStep.ts reads.
More rows meet at the point the first full step lands on than are independent there, so more than one set of
multipliers is valid, and scipy's choice can shorten that step and go on to the minimum. Each program is given with all
its rows and without the "extra" ones (one redundant row, or the other rows of a corner where none is redundant), where
scipy stops too. "minimum" is the program's, by hand; "stop" is where the full step lands;
"scipy_x" holds scipy's answers (default options) with f scaled by 1, 1 + 1E-12 and 1 - 1E-12, and "scipy_from_stop"
the same started at the stop. A second search from the answer with f times a thousand reaches the minimum of every program but
those whose "remedy" is "none", where a steep penalty term keeps it at the stop. Elsewhere "remedy" is what does alone:
"restart", the second search; "scale", f times a thousand from the start, where a search from the answer stays (scipy's
too); or "both", where neither does. "held" counts the rows and bounds met at the stop, and "rank" those independent. In "formula", START stands for the start and SCALED( for the
factor on f, so the test can apply either.
Regenerate with:  uv run tests/tools/generate_minimize_equal_step_reference.py
"""

import json
from pathlib import Path

import numpy as np
from scipy.optimize import LinearConstraint, minimize

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "minimize-equal-step-reference.json"
SCALES = (1.0, 1 + 1e-12, 1 - 1e-12)

PROGRAMS = [
    {
        "objective": lambda p: -p[0] - 3 * p[1] + 2 * p[1] ** 2,
        "lambda": "-INDEX(p,1)-3*INDEX(p,2)+2*INDEX(p,2)^2",
        "start": [2, 0],
        "lower": None,
        "rows": [[1, 0], [0, 1], [1, 1]],
        "rhs": [1, 1, 2],
        "extra": [2],
        "minimum": [1, 0.75],
        "stop": [1, 1],
        "remedy": "restart",
    },
    {
        "objective": lambda p: 32 + p[0] + 4.5 * p[1] + 2 * p[2] + 12 * p[0] ** 2,
        "lambda": "32+INDEX(p,1)+4.5*INDEX(p,2)+2*INDEX(p,3)+12*INDEX(p,1)^2",
        "start": [0, 3, 0],
        "lower": -5,
        "rows": [[-1, 0, 0], [0, -1, 0], [-1, -1, 0]],
        "rhs": [-1, -1, -2],
        "extra": [2],
        "minimum": [1, 1, -5],
        "stop": [1, 1, -2],
        "remedy": "restart",
    },
    {
        "objective": lambda p: -p[0] + p[1] / 2048 + 4 * max(0, 0.375 - p[1]) ** 2,
        "lambda": "-INDEX(p,1)+INDEX(p,2)/2048+4*MAX(0,0.375-INDEX(p,2))^2",
        "start": [2, 0],
        "lower": None,
        "rows": [[1, 0], [0, 1], [1, 1], [0, -1]],
        "rhs": [1, 1, 2, -0.5],
        "extra": [2],
        "minimum": [1, 0.5],
        "stop": [1, 1],
        "remedy": "scale",
    },
    {
        "objective": lambda p: -2 * p[0] + 40 / 141 * (p[0] - 2) ** 2 + 40 / 19 * max(0, 0.95 - p[1]) ** 2 + 0.008 * max(0, p[1] - 0.95) ** 2,
        "lambda": "-2*INDEX(p,1)+40/141*(INDEX(p,1)-2)^2+40/19*MAX(0,0.95-INDEX(p,2))^2+0.008*MAX(0,INDEX(p,2)-0.95)^2",
        "start": [2, 0],
        "lower": None,
        "rows": [[1, 0], [0, 1], [1, 1]],
        "rhs": [1, 1, 2],
        "extra": [2],
        "minimum": [1, 0.95],
        "stop": [1, 1],
        "remedy": "scale",
    },
    {
        "objective": lambda p: -p[0] - 3 * p[1] + 2 * p[1] ** 2 + p[2] ** 2,
        "lambda": "-INDEX(p,1)-3*INDEX(p,2)+2*INDEX(p,2)^2+INDEX(p,3)^2",
        "start": [2, 0, 0],
        "lower": None,
        "rows": [[1, 0, 0], [0, 1, 0], [1, 1, 1], [1, 1, -1], [0.875, 1, 0.9375], [0.875, 1, -0.9375]],
        "rhs": [1, 1, 2, 2, 1.875, 1.875],
        "extra": [2, 3, 4, 5],
        "minimum": [1, 0.75, 0],
        "stop": [1, 1, 0],
        "remedy": "restart",
    },
    {
        "objective": lambda p: -p[0] - 3 * p[1] + 2 * p[1] ** 2 + p[2] ** 2 + p[3] ** 2,
        "lambda": "-INDEX(p,1)-3*INDEX(p,2)+2*INDEX(p,2)^2+INDEX(p,3)^2+INDEX(p,4)^2",
        "start": [2, 0, 0, 0],
        "lower": None,
        "rows": [[1, 0, 0, 0], [0, 1, 0, 0], [1, 1, 1, 0], [1, 1, -1, 0], [1, 1, 0, 1], [1, 1, 0, -1]],
        "rhs": [1, 1, 2, 2, 2, 2],
        "extra": [2, 3, 4, 5],
        "minimum": [1, 0.75, 0, 0],
        "stop": [1, 1, 0, 0],
        "remedy": "restart",
    },
    {
        "objective": lambda p: -p[0] + 0.0015 * p[1] + 4 * max(0, 0.375 - p[1]) ** 2 + p[2] ** 2,
        "lambda": "-INDEX(p,1)+0.0015*INDEX(p,2)+4*MAX(0,0.375-INDEX(p,2))^2+INDEX(p,3)^2",
        "start": [2, 0, 0],
        "lower": None,
        "rows": [[1, 0, 0], [0, 1, 0], [1, 1, 1], [1, 1, -1], [0, -1, 0]],
        "rhs": [1, 1, 2, 2, -0.5],
        "extra": [2, 3],
        "minimum": [1, 0.5, 0],
        "stop": [1, 1, 0],
        "remedy": "restart",
    },
    {
        "objective": lambda p: -p[0] + p[1] / 2048 + (1 + 1 / 2048) * max(0, 1 - 1.5 * p[1]) ** 2,
        "lambda": "-INDEX(p,1)+INDEX(p,2)/2048+(1+1/2048)*MAX(0,1-1.5*INDEX(p,2))^2",
        "start": [2, 0],
        "lower": None,
        "rows": [[1, 0], [0, 1], [1, 1], [0, -1]],
        "rhs": [1, 1, 2, -0.75],
        "extra": [2],
        "minimum": [1, 0.75],
        "stop": [1, 1],
        "remedy": "both",
    },
    {
        "objective": lambda p: -p[0] + 5 / 2097152 * p[1] + 4 * max(0, 0.375 - p[1]) ** 2,
        "lambda": "-INDEX(p,1)+5/2097152*INDEX(p,2)+4*MAX(0,0.375-INDEX(p,2))^2",
        "start": [2, 0],
        "lower": None,
        "rows": [[1, 0], [0, 1], [1, 1], [0, -1]],
        "rhs": [1, 1, 2, -0.5],
        "extra": [2],
        "minimum": [1, 0.5],
        "stop": [1, 1],
        "remedy": "both",
    },
    {
        "objective": lambda p: -p[0] + 0.125 * p[1] + 1.125 * max(0, 1 - 1.5 * p[1]) ** 2 + 0.0625 * p[2] + 2**26 * max(0, 2 * p[1] + p[2] - 2) ** 2,
        "lambda": "-INDEX(p,1)+0.125*INDEX(p,2)+1.125*MAX(0,1-1.5*INDEX(p,2))^2+0.0625*INDEX(p,3)+2^26*MAX(0,2*INDEX(p,2)+INDEX(p,3)-2)^2",
        "start": [2, 0, 0],
        "lower": [-10, -10, 0],
        "upper": [10, 1, 10],
        "rows": [[1, 0, 0], [0, 1, 0], [1, 1, 0], [0, -1, 0], [0, -1, -1]],
        "rhs": [1, 1, 2, -0.75, -1],
        "extra": [2],
        "minimum": [1, 0.75, 0.25],
        "stop": [1, 1, 0],
        "remedy": "none",
    },
    {
        "objective": lambda p: (
            -p[0] + 0.008 * p[1] + (1.008 + 2**-18) * max(0, 1 - 1.5 * p[1]) ** 2 + 2**24 * max(0, 2**-21 + p[2] + (1 - p[1]) / 1024 + 0.01 * (1 - p[0])) ** 2
        ),
        "lambda": (
            "-INDEX(p,1)+0.008*INDEX(p,2)+(1.008+2^(-18))*MAX(0,1-1.5*INDEX(p,2))^2"
            "+2^24*MAX(0,2^(-21)+INDEX(p,3)+(1-INDEX(p,2))/1024+0.01*(1-INDEX(p,1)))^2"
        ),
        "start": [2, 0, 0],
        "lower": None,
        "rows": [[1, 0, 0], [0, 1, 0], [1, 1, 0], [0, -1, 0], [0, 0, -1], [0, 0, 1]],
        "rhs": [1, 1, 2, -0.9998, 2**-21, 0],
        "extra": [2],
        "minimum": [1, 0.9998, 0],
        "stop": [1, 1, 0],
        "remedy": "none",
    },
]


def literal(rows):
    return "{" + ";".join(",".join(str(value) for value in row) for row in rows) + "}"


def box(program):
    """The lower and upper bound of each variable, None where it has none."""
    size = len(program["start"])
    sides = [program["lower"], program.get("upper")]
    return [side if isinstance(side, list) else [side] * size for side in sides]


def bound_text(side):
    return "" if None in side else literal([side])


def held_normals(program, kept):
    """The normals of the rows and bounds met at the stop."""
    stop = np.array(program["stop"], float)
    rows = [program["rows"][at] for at in kept if np.dot(program["rows"][at], stop) == program["rhs"][at]]
    units = np.eye(len(stop)).tolist()
    return rows + [units[k] for side in box(program) for k, bound in enumerate(side) if bound == stop[k]]


def scipy_answer(program, kept, start, scale):
    found = minimize(
        lambda p: scale * program["objective"](p),
        start,
        method="SLSQP",
        bounds=list(zip(*box(program))),
        constraints=LinearConstraint(np.array([program["rows"][at] for at in kept], float), -np.inf, np.array([program["rhs"][at] for at in kept], float)),
    )
    assert found.success, found.message
    return found.x.tolist()


def case(program, all_rows):
    kept = [at for at in range(len(program["rows"])) if all_rows or at not in program["extra"]]
    lower, upper = box(program)
    held = held_normals(program, kept)
    rows, rhs = literal([program["rows"][at] for at in kept]), literal([[program["rhs"][at]] for at in kept])
    return {
        "formula": f"=MINIMIZE(LAMBDA(p,SCALED({program['lambda']})),START,{bound_text(lower)},{bound_text(upper)},,{rows},{rhs})",
        "lambda": program["lambda"],
        "rows": [program["rows"][at] for at in kept],
        "rhs": [program["rhs"][at] for at in kept],
        "lower": lower,
        "upper": upper,
        "held": len(held),
        "rank": int(np.linalg.matrix_rank(np.array(held, float))),
        "start": program["start"],
        "all_rows": all_rows,
        "minimum": program["minimum"],
        "stop": program["stop"],
        "remedy": program["remedy"],
        "scipy_x": [scipy_answer(program, kept, program["start"], scale) for scale in SCALES],
        "scipy_from_stop": [scipy_answer(program, kept, program["stop"], scale) for scale in SCALES],
    }


def main():
    cases = [case(program, all_rows) for program in PROGRAMS for all_rows in (True, False)]
    OUT.write_text(json.dumps({"scipy": "1.18.1", "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
