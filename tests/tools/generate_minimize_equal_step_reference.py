# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Programs whose subproblem's multipliers are not unique, on which MINIMIZE stops short and scipy 1.18.1 does not.

Writes tests/engine/fixtures/minimize-equal-step-reference.json, which tests/engine/test_minimizeEqualStep.ts reads.
A redundant row meets the others at the point the first full step lands on, so more than one set of multipliers is
valid, and scipy's choice can shorten that step and go on to the minimum. Each program is given with its redundant row
and without it, where scipy stops too. "minimum" is the program's, by hand; "stop" is where the full step lands;
"scipy_x" holds scipy's answers (default options) with f scaled by 1, 1 + 1E-12 and 1 - 1E-12, and "scipy_from_stop"
the same started at the stop. "remedy" is what reaches the minimum: "restart", a second search from the answer, where
only the full step's unchanged f stopped the first; or "scale", f times a thousand, where f is nearly flat on the way
left, so a search from the answer stays (scipy's too). In "formula", START stands for the start and SCALED( for the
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
        "redundant": 2,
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
        "redundant": 2,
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
        "redundant": 2,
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
        "redundant": 2,
        "minimum": [1, 0.95],
        "stop": [1, 1],
        "remedy": "scale",
    },
]


def literal(rows):
    return "{" + ";".join(",".join(str(value) for value in row) for row in rows) + "}"


def scipy_answer(program, kept, start, scale):
    found = minimize(
        lambda p: scale * program["objective"](p),
        start,
        method="SLSQP",
        bounds=[(program["lower"], None)] * len(start),
        constraints=LinearConstraint(np.array([program["rows"][at] for at in kept], float), -np.inf, np.array([program["rhs"][at] for at in kept], float)),
    )
    assert found.success, found.message
    return found.x.tolist()


def case(program, redundant):
    kept = [at for at in range(len(program["rows"])) if redundant or at != program["redundant"]]
    lower = "" if program["lower"] is None else program["lower"]
    rows, rhs = literal([program["rows"][at] for at in kept]), literal([[program["rhs"][at]] for at in kept])
    return {
        "formula": f"=MINIMIZE(LAMBDA(p,SCALED({program['lambda']})),START,{lower},,,{rows},{rhs})",
        "start": program["start"],
        "redundant": redundant,
        "minimum": program["minimum"],
        "stop": program["stop"],
        "remedy": program["remedy"],
        "scipy_x": [scipy_answer(program, kept, program["start"], scale) for scale in SCALES],
        "scipy_from_stop": [scipy_answer(program, kept, program["stop"], scale) for scale in SCALES],
    }


def main():
    cases = [case(program, redundant) for program in PROGRAMS for redundant in (True, False)]
    OUT.write_text(json.dumps({"scipy": "1.18.1", "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
