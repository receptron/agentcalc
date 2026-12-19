# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Programs on which scipy 1.18.1 accepts a row's miss that MINIMIZE does not.

Writes tests/engine/fixtures/minimize-row-tolerance-reference.json, which tests/engine/test_minimizeRowTolerance.ts
reads. "large": x so large that no double meets the row to 1E-6; scipy's rounded sum reads its miss as 0. "missed":
scipy stops at its start, whose miss its own 1E-6 test accepts; "stop" is where MINIMIZE, which goes on to meet the
row, stops, and scipy too once the row is scaled up so that its test sees the miss. "scipy_x" holds scipy's answers
(default options) with f scaled by 1, 1 + 1E-12 and 1 - 1E-12, "scipy_from_stop" the same started at the stop, and
"scipy_row_scaled" the same from the start with both sides of the row times ROW_SCALES.
Regenerate with:  uv run tests/tools/generate_minimize_row_tolerance_reference.py
"""

import json
from pathlib import Path

import numpy as np
from scipy.optimize import LinearConstraint, minimize

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "minimize-row-tolerance-reference.json"
SCALES = (1.0, 1 + 1e-12, 1 - 1e-12)
ROW_SCALES = (1e3, 1e6)

PROGRAMS = [
    {
        "label": "large",
        "objective": lambda p: p[0],
        "lambda": "SUM(p)",
        "start": [0],
        "row": [7],
        "rhs": 1e12,
        "stop": [1e12 / 7],
        "minimum": [1e12 / 7],
    },
    {
        "label": "missed",
        "objective": lambda p: 100 * max(0, p[0] - 1e-4) ** 2 + 1e-8 * (1000 - p[1]) ** 2,
        "lambda": "100*MAX(0,INDEX(p,1)-0.0001)^2+0.00000001*(1000-INDEX(p,2))^2",
        "start": [0, 0],
        "row": [0.001, 0],
        "rhs": 5e-7,
        "stop": [0.0005, 0.00022463574573366128],
        "minimum": [0.0005, 1000],
    },
    {
        "label": "missed",
        "objective": lambda p: 100 * max(0, p[0] - 1e-4 - 0.01325 * p[1]) ** 2,
        "lambda": "100*MAX(0,INDEX(p,1)-0.0001-0.01325*INDEX(p,2))^2",
        "start": [0, 0],
        "row": [0.001, 0],
        "rhs": 5e-7,
        "stop": [0.0005, 0.001347771084220491],
        "minimum": [0.0005, 0.0004 / 0.01325],
    },
    {
        "label": "missed",
        "objective": lambda p: 1000 * max(0, p[0] - 2 * p[1] - 5e-5) ** 2 + 10 * p[1] ** 2,
        "lambda": "1000*MAX(0,INDEX(p,1)-2*INDEX(p,2)-0.00005)^2+10*INDEX(p,2)^2",
        "start": [0, 0],
        "row": [0.001, 0],
        "rhs": 5e-7,
        "stop": [0.0005, 0.0006486273028611036],
        "minimum": [0.0005, 0.9 / 4010],
    },
]


def scipy_answer(program, start, scale, row_scale=1.0):
    level = row_scale * program["rhs"]
    row = LinearConstraint(row_scale * np.array([program["row"]], float), level, level)
    found = minimize(lambda p: scale * program["objective"](p), start, method="SLSQP", constraints=row)
    assert found.success, found.message
    return found.x.tolist()


def case(program):
    kept = {key: value for key, value in program.items() if key != "objective"}
    return {
        **kept,
        "scipy_x": [scipy_answer(program, program["start"], scale) for scale in SCALES],
        "scipy_from_stop": [scipy_answer(program, program["stop"], scale) for scale in SCALES],
        "scipy_row_scaled": [scipy_answer(program, program["start"], scale, row_scale) for row_scale in ROW_SCALES for scale in SCALES],
    }


def main():
    OUT.write_text(json.dumps({"scipy": "1.18.1", "cases": [case(program) for program in PROGRAMS]}, indent=2) + "\n")


if __name__ == "__main__":
    main()
