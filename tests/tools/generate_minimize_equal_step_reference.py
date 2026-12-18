# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Programs on which an SLSQP search stops after a full step that leaves f unchanged, against scipy 1.18.1.

Writes tests/engine/fixtures/minimize-equal-step-reference.json, which tests/engine/test_minimizeEqualStep.ts reads.
Kraft's test on the change in f (below 1E-6) then holds at a point that is no minimum, in scipy as in MINIMIZE. With a
redundant row the subproblem's multipliers are not unique, and scipy's choice can shorten that step and go on to the
minimum. Each program is given with its redundant last row and without it. "minimum" is the program's, by hand;
"stop" is where the full step lands; "scipy_x" holds scipy's answers (default options) with f scaled by 1, 1 + 1E-12
and 1 - 1E-12. In "formula", START stands for the start, so the test can search again from the answer.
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
        "minimum": [1, 0.75],
        "stop": [1, 1],
    },
    {
        "objective": lambda p: 32 + p[0] + 4.5 * p[1] + 2 * p[2] + 12 * p[0] ** 2,
        "lambda": "32+INDEX(p,1)+4.5*INDEX(p,2)+2*INDEX(p,3)+12*INDEX(p,1)^2",
        "start": [0, 3, 0],
        "lower": -5,
        "rows": [[-1, 0, 0], [0, -1, 0], [-1, -1, 0]],
        "rhs": [-1, -1, -2],
        "minimum": [1, 1, -5],
        "stop": [1, 1, -2],
    },
]


def literal(rows):
    return "{" + ";".join(",".join(str(value) for value in row) for row in rows) + "}"


def scipy_answer(program, count, scale):
    found = minimize(
        lambda p: scale * program["objective"](p),
        program["start"],
        method="SLSQP",
        bounds=[(program["lower"], None)] * len(program["start"]),
        constraints=LinearConstraint(np.array(program["rows"][:count], float), -np.inf, np.array(program["rhs"][:count], float)),
    )
    assert found.success, found.message
    return found.x.tolist()


def case(program, redundant):
    count = len(program["rows"]) - (0 if redundant else 1)
    lower = "" if program["lower"] is None else program["lower"]
    rows, rhs = literal(program["rows"][:count]), literal([[value] for value in program["rhs"][:count]])
    return {
        "formula": f"=MINIMIZE(LAMBDA(p,{program['lambda']}),START,{lower},,,{rows},{rhs})",
        "start": program["start"],
        "redundant": redundant,
        "minimum": program["minimum"],
        "stop": program["stop"],
        "scipy_x": [scipy_answer(program, count, scale) for scale in SCALES],
    }


def main():
    cases = [case(program, redundant) for program in PROGRAMS for redundant in (True, False)]
    OUT.write_text(json.dumps({"scipy": "1.18.1", "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
