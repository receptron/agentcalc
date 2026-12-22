# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference answers for SOLVE.SYSTEM, from scipy.optimize.root (method="hybr" and method="lm").

Writes tests/engine/fixtures/solve-system-reference.json, which tests/engine/test_solveSystem.ts compares the
engine against. Each case is a seeded system with a known root (polynomial, trigonometric, exponential, in two
or three unknowns), started a short way from it, or an overdetermined one for "lm" (consistent, or a noisy
exponential fit whose answer is the least-squares point). scipy's root and residual norm are recorded with
tight tolerances; the path is not. A case scipy does not solve records root null.
Regenerate with:  uv run tests/tools/generate_solve_system_reference.py  (then `yarn format`).
"""

import json
import math
import random
import re
from pathlib import Path

import numpy as np
from scipy.optimize import root

SEED = 68
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "solve-system-reference.json"
CASES = 6
TIGHT = 1e-14
# A square case counts as solved by scipy when its residual norm is below this.
SOLVED = 1e-10

rng = random.Random(SEED)


def rounded(low, high, digits=2):
    return round(rng.uniform(low, high), digits)


def number(value):
    return repr(float(value)).replace("e", "E")


def to_formula(expression):
    """A Python expression in x1, x2, x3 written as the engine's: INDEX(v,k), ^ and upper-case functions."""
    text = re.sub(r"x(\d)", r"INDEX(v,\1)", expression.replace("**", "^"))
    return re.sub(r"\b(sin|cos|exp)\(", lambda match: match.group(1).upper() + "(", text)


def to_python(expression):
    return eval(f"lambda x1=0, x2=0, x3=0: {expression}", {"sin": math.sin, "cos": math.cos, "exp": math.exp})  # noqa: S307


def shifted(expressions, truth):
    """Each expression less its value at the root, so the root solves the system."""
    names = {f"x{index + 1}": value for index, value in enumerate(truth)}
    return [f"({text}) - {number(to_python(text)(**names))}" for text in expressions]


def two_unknowns():
    a, b, c = rounded(0.5, 2), rounded(0.2, 0.8), rounded(0.5, 1.5)
    return [
        (["x1**2 + x2**2", f"x1 - {a}*x2"], [rounded(0.5, 2), rounded(0.5, 2)]),
        ([f"x1 + {b}*sin(x2)", f"x2 + {b}*cos(x1)"], [rounded(-2, 2), rounded(-2, 2)]),
        ([f"exp({b}*x1) + x2", f"x1*x2 + {c}*x1"], [rounded(0.5, 2), rounded(-2, -0.5)]),
        (["10*(x2 - x1**2)", "1 - x1"], [1.0, 1.0]),
    ]


def three_unknowns():
    a, b = rounded(0.5, 2), rounded(0.2, 0.8)
    return [
        ([f"x1**2 + x2 + x3", f"x1 + x2**2 - {a}*x3", "x1*x2*x3"], [rounded(0.5, 2), rounded(0.5, 2), rounded(0.5, 2)]),
        ([f"x1 + {b}*sin(x2*x3)", f"x2 + {b}*cos(x1 + x3)", f"x3 + exp(-{b}*x1)"], [rounded(-1, 1), rounded(-1, 1), rounded(-1, 1)]),
    ]


def solved(system, start, method):
    with np.errstate(all="ignore"):
        options = {"xtol": TIGHT} if method == "hybr" else {"xtol": TIGHT, "ftol": TIGHT}
        found = root(system, np.array(start, dtype=float), method=method, options=options)
    return found.x, float(np.linalg.norm(system(found.x)))


def case(expressions, start, method, square=True):
    python = [to_python(text) for text in expressions]
    system = lambda x: np.array([f(*x) for f in python])  # noqa: E731
    column = "{" + ";".join(number(value) for value in start) + "}"
    formula = f'=SOLVE.SYSTEM(LAMBDA(v, VSTACK({", ".join(to_formula(text) for text in expressions)})), {column}, "{method}")'
    x, norm = solved(system, start, method)
    found = not square or norm < SOLVED
    return {"formula": formula, "method": method, "unknowns": len(start), "equations": len(expressions), "root": [float(v) for v in x] if found else None, "norm": norm}


def square_cases():
    cases = []
    for _ in range(CASES):
        for expressions, truth in two_unknowns() + three_unknowns():
            start = [value + rounded(-0.3, 0.3) for value in truth]
            system = shifted(expressions, truth)
            cases += [case(system, start, "hybr"), case(system, start, "lm")]
    return cases


def overdetermined_cases():
    cases = []
    for _ in range(CASES):
        a, b = rounded(1, 5), rounded(-0.8, -0.2)
        ts = [0, 1, 2, 3, 4]
        exact = [f"x1*exp(x2*{t}) - {number(a * math.exp(b * t))}" for t in ts]
        noisy = [f"x1*exp(x2*{t}) - {number(round(a * math.exp(b * t) + rng.gauss(0, 0.05), 3))}" for t in ts]
        cases += [case(exact, [1.0, -0.1], "lm", False), case(noisy, [1.0, -0.1], "lm", False)]
    return cases


def no_root_cases():
    return [case(["x1**2 + 1", "x2"], [1.0, 1.0], method) for method in ("hybr", "lm")]


cases = square_cases() + overdetermined_cases() + no_root_cases()
OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases -> {OUT}")
