# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2"]
# ///
"""Reference answers for TRAPEZOID and GRADIENT.

Writes tests/engine/fixtures/calculus-reference.json, which tests/engine/test_calculus.ts compares
the engine against. Each answer is what numpy.trapezoid(y, x) and numpy.gradient(y, x) (the default
edge_order=1) return, over generated series: unit spacing, even and uneven positions, positions
that step backwards, repeated positions, and values large enough to overflow. Where numpy answers
inf or nan, the expected cell is #DIV/0! when the point's rate divides by a step of 0, else #NUM!.
Regenerate with:  python3 tests/tools/generate_calculus_reference.py
(or uv run tests/tools/generate_calculus_reference.py)
"""

import json
import math
import random
import warnings
from pathlib import Path

import numpy as np

SEED = 1111
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
LENGTHS = [1, 2, 3, 4, 5, 7, 10, 16, 33]
HUGE = 1e308


def number_text(value):
    return repr(float(value)) if math.isfinite(value) else None


def values_of(rng, length):
    kind = rng.choice(["whole", "decimal", "wide"])
    if kind == "whole":
        return [float(rng.randint(-20, 20)) for _ in range(length)]
    if kind == "decimal":
        return [round(rng.uniform(-100, 100), 3) for _ in range(length)]
    return [rng.choice([-1, 1]) * 10 ** rng.uniform(-6, 6) for _ in range(length)]


def positions_of(rng, length):
    kind = rng.choice(["even", "uneven", "uneven", "backwards", "repeated"])
    start = round(rng.uniform(-10, 10), 2)
    if kind == "even":
        step = rng.choice([0.5, 1.0, 2.0, 0.1])
        return [start + step * index for index in range(length)]
    steps = [round(rng.uniform(0.05, 3), 3) for _ in range(length)]
    if kind == "backwards":
        steps = [-step for step in steps]
    if kind == "repeated" and length > 1:
        steps[rng.randrange(length)] = 0.0
    return [start + sum(steps[:index]) for index in range(length)]


def gradient_cells(values, positions):
    if len(values) < 2:
        return ["#VALUE!"]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        rates = np.gradient(np.array(values), *([np.array(positions)] if positions is not None else []))
    steps = np.diff(np.array(positions)) if positions is not None else np.ones(len(values) - 1)
    last = len(values) - 1

    def used_steps(index):
        if index == 0:
            return [steps[0]]
        if index == last:
            return [steps[-1]]
        return [steps[index - 1], steps[index]]

    return [number_text(rate) or ("#DIV/0!" if 0 in used_steps(index) else "#NUM!") for index, rate in enumerate(rates)]


def trapezoid_cell(values, positions):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        area = np.trapezoid(np.array(values), *([np.array(positions)] if positions is not None else []))
    return number_text(area) or "#NUM!"


def cases_for(values, positions):
    length = len(values)
    columns = [values] if positions is None else [values, positions]
    x_part = "" if positions is None else f", B1:B{length}"
    return [
        {"formula": f"=TRAPEZOID(A1:A{length}{x_part})", "columns": columns, "values": [trapezoid_cell(values, positions)]},
        {"formula": f"=GRADIENT(A1:A{length}{x_part})", "columns": columns, "values": gradient_cells(values, positions)},
    ]


def generated_cases(rng):
    cases = []
    for length in LENGTHS:
        for _ in range(3):
            values = values_of(rng, length)
            cases += cases_for(values, None)
            cases += cases_for(values, positions_of(rng, length))
    return cases


def documented_cases():
    return (
        cases_for([1.0, 2.0, 3.0], [0.0, 1.0, 2.0])
        + cases_for([1.0, 4.0, 9.0, 16.0], None)
        + cases_for([1.0, 4.0, 9.0, 16.0], [0.0, 1.0, 3.0, 4.0])
        + cases_for([HUGE, HUGE, -HUGE], [0.0, 10.0, 20.0])
        + cases_for([1.0, 2.0, 3.0], [5.0, 5.0, 5.0])
    )


def main():
    rng = random.Random(SEED)
    cases = documented_cases() + generated_cases(rng)
    path = FIXTURES / "calculus-reference.json"
    path.write_text(json.dumps({"numpy": np.__version__, "cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {path}")


if __name__ == "__main__":
    main()
