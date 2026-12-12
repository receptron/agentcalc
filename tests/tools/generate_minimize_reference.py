# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference answers for MINIMIZE, MAXIMIZE, MINIMIZE.SCALAR and MAXIMIZE.SCALAR, from scipy 1.18.1.

Writes tests/engine/fixtures/minimize-reference.json, which tests/engine/test_minimize.ts compares the
engine against:
- scalar: scipy.optimize.minimize_scalar, "brent" without bounds and "bounded" with them, both at the engine's
  tolerance 1.48e-8 (brent's xtol, bounded's xatol); x is null where scipy finds no bracket or does not
  succeed. The engine runs the same algorithms, so x must agree within that tolerance.
- vector: scipy.optimize.minimize at its default options ("fun", what the engine must be no worse than), and
  again at tight options with every method the case lists; the best of those is "x_best", where the
  engine's x must land within the tests' tolerance (scipy's forward-difference gradient stops BFGS short, so
  one method alone is not always the most accurate). Every fixture has one minimum in reach of the start,
  so the location is well defined.
Each formula's LAMBDA is the same function as the Python one beside it; a maximising case negates it.
Regenerate with:  uv run tests/tools/generate_minimize_reference.py
"""

import json
import math
from pathlib import Path

import numpy as np
from scipy.optimize import minimize, minimize_scalar

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "minimize-reference.json"
TOLERANCE = 1.48e-8
TIGHT = {
    "Nelder-Mead": {"xatol": 1e-12, "fatol": 1e-16, "maxfev": 100000, "maxiter": 100000},
    "BFGS": {"gtol": 1e-12, "maxiter": 100000},
    "L-BFGS-B": {"ftol": 1e-16, "gtol": 1e-12, "maxiter": 100000, "maxfun": 100000},
}
METHOD_WORDS = {"Nelder-Mead": "nelder-mead", "BFGS": "bfgs", "L-BFGS-B": "l-bfgs-b"}

# (LAMBDA text, Python function, bounds or None, sense); sense -1 is MAXIMIZE.SCALAR.
SCALARS = [
    ("LAMBDA(x, (x-2)^2+1)", lambda x: (x - 2) ** 2 + 1, None, 1),
    ("LAMBDA(x, COS(x))", math.cos, None, 1),
    ("LAMBDA(x, EXP(x)-2*x)", lambda x: math.exp(x) - 2 * x, None, 1),
    ("LAMBDA(x, x^4-3*x^3+2)", lambda x: x**4 - 3 * x**3 + 2, None, 1),
    ("LAMBDA(x, (x-1000)^2)", lambda x: (x - 1000) ** 2, None, 1),
    ("LAMBDA(x, ABS(x-0.3))", lambda x: abs(x - 0.3), None, 1),
    ("LAMBDA(x, -x)", lambda x: -x, None, 1),
    ("LAMBDA(x, x*EXP(-x))", lambda x: x * math.exp(-x), None, -1),
    ("LAMBDA(x, SIN(x))", math.sin, (0, 6), 1),
    ("LAMBDA(x, x*EXP(-x))", lambda x: x * math.exp(-x), (0, 5), -1),
    ("LAMBDA(x, (x-5)^2)", lambda x: (x - 5) ** 2, (0, 2), 1),
    ("LAMBDA(x, x*LN(x))", lambda x: x * math.log(x), (0.01, 2), 1),
    ("LAMBDA(x, 1/x+x)", lambda x: 1 / x + x, (0.1, 10), 1),
    ("LAMBDA(x, COS(3*x)+x/2)", lambda x: math.cos(3 * x) + x / 2, (-0.5, 1.5), 1),
    ("LAMBDA(x, (x-3)^2)", lambda x: (x - 3) ** 2, (3, 3), 1),
]


def rosen(p):
    return sum(100 * (p[i + 1] - p[i] ** 2) ** 2 + (1 - p[i]) ** 2 for i in range(len(p) - 1))


ROSEN = "LAMBDA(p, SUM(100*(DROP(p,,1)-DROP(p,,-1)^2)^2+(1-DROP(p,,-1))^2))"

# (LAMBDA text, Python function of a list, start, lower, upper, sense, methods); a column start is a list of lists.
VECTORS = [
    (ROSEN, rosen, [-1.2, 1], None, None, 1, ["Nelder-Mead", "BFGS", "L-BFGS-B"]),
    (ROSEN, rosen, [1.3, 0.7, 0.8, 1.9], None, None, 1, ["Nelder-Mead", "BFGS", "L-BFGS-B"]),
    ("LAMBDA(p, SUMSQ(p-{3,-1,2}))", lambda p: (p[0] - 3) ** 2 + (p[1] + 1) ** 2 + (p[2] - 2) ** 2, [0, 0, 0], None, None, 1, ["Nelder-Mead", "BFGS"]),
    (
        "LAMBDA(p, (INDEX(p,1)+2*INDEX(p,2)-7)^2+(2*INDEX(p,1)+INDEX(p,2)-5)^2)",
        lambda p: (p[0] + 2 * p[1] - 7) ** 2 + (2 * p[0] + p[1] - 5) ** 2,
        [0, 0], None, None, 1, ["Nelder-Mead", "BFGS", "L-BFGS-B"],
    ),
    (
        "LAMBDA(p, EXP(INDEX(p,1)-1)+EXP(1-INDEX(p,2))+(INDEX(p,1)-INDEX(p,2))^2)",
        lambda p: math.exp(p[0] - 1) + math.exp(1 - p[1]) + (p[0] - p[1]) ** 2,
        [0, 0], None, None, 1, ["Nelder-Mead", "BFGS"],
    ),
    (
        "LAMBDA(p, 4*INDEX(p,1)^2+2*INDEX(p,1)*INDEX(p,2)+3*INDEX(p,2)^2-INDEX(p,1)+5*INDEX(p,2))",
        lambda p: 4 * p[0] ** 2 + 2 * p[0] * p[1] + 3 * p[1] ** 2 - p[0] + 5 * p[1],
        [10, -10], None, None, 1, ["Nelder-Mead", "BFGS", "L-BFGS-B"],
    ),
    ("LAMBDA(p, -SUMSQ(p-{1,2})+5)", lambda p: -((p[0] - 1) ** 2 + (p[1] - 2) ** 2) + 5, [0, 0], None, None, -1, ["Nelder-Mead", "BFGS"]),
    ("LAMBDA(p, SUMSQ(p-{1000,-2000}))", lambda p: (p[0] - 1000) ** 2 + (p[1] + 2000) ** 2, [1, 1], None, None, 1, ["Nelder-Mead", "BFGS"]),
    (ROSEN, rosen, [0, 0], [-2, -2], [0.5, 2], 1, ["L-BFGS-B", "Nelder-Mead"]),
    ("LAMBDA(p, SUMSQ(p-{3,-1}))", lambda p: (p[0] - 3) ** 2 + (p[1] + 1) ** 2, [0, 0], [0, 0], [2, 2], 1, ["L-BFGS-B", "Nelder-Mead"]),
    ("LAMBDA(p, SUMSQ(p-{3;-1}))", lambda p: (p[0] - 3) ** 2 + (p[1] + 1) ** 2, [[1], [1]], [-5, -5], [5, 0], 1, ["L-BFGS-B"]),
    (
        "LAMBDA(p, (INDEX(p,1)-1)^2+(INDEX(p,2)-INDEX(p,1)^2)^2)",
        lambda p: (p[0] - 1) ** 2 + (p[1] - p[0] ** 2) ** 2,
        [-1, 2], [-3, 1.5], [3, 3], 1, ["L-BFGS-B"],
    ),
]


def number(value):
    return float(value)


def scalar_case(text, f, bounds, sense):
    g = (lambda x: -f(x)) if sense < 0 else f
    try:
        if bounds is None:
            result = minimize_scalar(g, method="brent", options={"xtol": TOLERANCE})
        else:
            result = minimize_scalar(g, bounds=bounds, method="bounded", options={"xatol": TOLERANCE})
        ok = bool(result.success) and math.isfinite(result.fun)
    except Exception:  # scipy raises for a missing bracket in some versions
        ok = False
    name = "MAXIMIZE.SCALAR" if sense < 0 else "MINIMIZE.SCALAR"
    args = "" if bounds is None else f", {bounds[0]}, {bounds[1]}"
    return {
        "kind": "scalar",
        "formula": f"={name}({text}{args})",
        "x": number(result.x) if ok else None,
        "fun": number(sense * result.fun) if ok else None,
        "bounded": bounds is not None,
    }


def array_text(values, column):
    return "{" + (";" if column else ",").join(repr(v) for v in values) + "}"


def vector_cases(text, f, start, lower, upper, sense, methods):
    column = isinstance(start[0], list)
    flat = [row[0] for row in start] if column else start
    g = (lambda p: -f(list(p))) if sense < 0 else (lambda p: f(list(p)))
    bounds = None if lower is None else list(zip(lower, upper))
    best = min((minimize(g, np.array(flat, dtype=float), method=method, bounds=bounds, options=TIGHT[method]) for method in methods), key=lambda result: result.fun)
    return [vector_case(text, g, flat, column, lower, upper, sense, method, bounds, best) for method in methods]


def vector_case(text, g, flat, column, lower, upper, sense, method, bounds, best):
    plain = minimize(g, np.array(flat, dtype=float), method=method, bounds=bounds)
    name = "MAXIMIZE" if sense < 0 else "MINIMIZE"
    box = ", , " if lower is None else f", {array_text(lower, column)}, {array_text(upper, column)}"
    return {
        "kind": "vector",
        "formula": f'={name}({text}, {array_text(flat, column)}{box}, "{METHOD_WORDS[method]}")',
        "column": column,
        "fun": number(sense * plain.fun),
        "success": bool(plain.success),
        "x_best": [number(v) for v in best.x],
        "fun_best": number(sense * best.fun),
    }


def main():
    cases = [scalar_case(*case) for case in SCALARS]
    cases += [case for vector in VECTORS for case in vector_cases(*vector)]
    OUT.write_text(json.dumps({"scipy": "1.18.1", "cases": cases}, indent=2) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
