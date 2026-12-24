# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference answers for INTEGRATE, ROOT and DERIVATIVE, from scipy 1.18.1.

Writes tests/engine/fixtures/lambda-calculus-reference.json, which tests/engine/test_lambdaCalculus.ts
compares the engine against:
- integrate: scipy.integrate.quad (QAGS, QAGI for an infinite limit) at its default tolerances, with its
  abserr and the number of pieces it summed; the engine must agree within its own error estimate plus quad's,
  and where quad settles in one piece its estimate must be quad's, as both sum that piece by the same rule.
- root: scipy.optimize.brentq in a bracket (xtol 2e-12, rtol 4ε) and root_scalar(x0=…, method="secant") (the
  secant method from one guess, tol 1.48e-8); the engine must agree within that tolerance, and fail (root null) where brentq does.
- derivative: scipy.differentiate.derivative (first) and hessian (second), with their error estimates
  (null where scipy fails, as near the edge of LN's domain), and the closed form.
Each formula's LAMBDA is the same function as the Python one beside it.
Regenerate with:  uv run tests/tools/generate_lambda_calculus_reference.py
"""

import json
import math
from pathlib import Path

import numpy as np
from scipy.differentiate import derivative, hessian
from scipy.integrate import quad
from scipy.optimize import brentq, root_scalar

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "lambda-calculus-reference.json"

# (LAMBDA text, Python function, lower, upper); "inf" / "-inf" in a formula is an infinite limit.
INTEGRALS = [
    ("LAMBDA(x, x^2)", lambda x: x**2, 0, 1),
    ("LAMBDA(x, SIN(x))", math.sin, 0, math.pi),
    ("LAMBDA(x, EXP(-(x^2)))", lambda x: math.exp(-(x**2)), "-inf", "inf"),
    ("LAMBDA(x, 1/(1+x^2))", lambda x: 1 / (1 + x**2), 0, "inf"),
    ("LAMBDA(x, EXP(x))", math.exp, "-inf", 0),
    ("LAMBDA(x, 1/SQRT(x))", lambda x: 1 / math.sqrt(x), 0, 1),
    ("LAMBDA(x, LN(x))", math.log, 0, 1),
    ("LAMBDA(x, x^-0.75)", lambda x: x**-0.75, 0, 1),
    ("LAMBDA(x, COS(10*x)*EXP(-x))", lambda x: math.cos(10 * x) * math.exp(-x), 0, 5),
    ("LAMBDA(x, ABS(x-0.3))", lambda x: abs(x - 0.3), 0, 1),
    ("LAMBDA(x, x*EXP(-x))", lambda x: x * math.exp(-x), 0, "inf"),
    ("LAMBDA(x, 1/(x^2+0.0001))", lambda x: 1 / (x**2 + 0.0001), -1, 1),
    ("LAMBDA(x, SQRT(1-x^2))", lambda x: math.sqrt(1 - x**2), -1, 1),
    ("LAMBDA(x, x^3-2*x)", lambda x: x**3 - 2 * x, 3, -2),
    ("LAMBDA(x, EXP(-x)*SIN(x)^2)", lambda x: math.exp(-x) * math.sin(x) ** 2, 1, "inf"),
    ("LAMBDA(x, 1/(1+x^4))", lambda x: 1 / (1 + x**4), "-inf", "inf"),
    ("LAMBDA(x, LN(1+x)/x)", lambda x: math.log1p(x) / x, 0.5, 2),
    ("LAMBDA(x, 1E-12*x)", lambda x: 1e-12 * x, 0, 1),
    ("LAMBDA(x, 1E+12*COS(x))", lambda x: 1e12 * math.cos(x), 0, 1),
    ("LAMBDA(x, x^30)", lambda x: x**30, 0, 1),
    ("LAMBDA(x, 1/((1+x)*(1+x)*(1+x)*(1+x)))", lambda x: 1 / ((1 + x) * (1 + x) * (1 + x) * (1 + x)), 0, "inf"),
    (
        "LAMBDA(x, 0.5*TANH(2*x+1) - 0.5*COSH(-2*x-0.5)*(2*x^2+2*x+1.5) + 2*3^(-0.5*x+0.5))",
        lambda x: 0.5 * math.tanh(2 * x + 1) - 0.5 * math.cosh(-2 * x - 0.5) * (2 * x**2 + 2 * x + 1.5) + 2 * 3 ** (-0.5 * x + 0.5),
        3.18,
        -2.49,
    ),
]

# (LAMBDA text, Python function, lower, upper) for brentq.
BRACKETS = [
    ("LAMBDA(x, x^2-2)", lambda x: x**2 - 2, 0, 2),
    ("LAMBDA(x, COS(x)-x)", lambda x: math.cos(x) - x, 0, 1),
    ("LAMBDA(x, x^3-2*x-5)", lambda x: x**3 - 2 * x - 5, 2, 3),
    ("LAMBDA(x, EXP(x)-10)", lambda x: math.exp(x) - 10, 3, 0),
    ("LAMBDA(x, LN(x)+x)", lambda x: math.log(x) + x, 0.1, 1),
    ("LAMBDA(x, TANH(x-0.7))", lambda x: math.tanh(x - 0.7), -10, 10),
    ("LAMBDA(x, (x-1)^3)", lambda x: (x - 1) ** 3, -2, 5),
    ("LAMBDA(x, SIN(x))", math.sin, 3, 4),
    ("LAMBDA(x, x-1E-9)", lambda x: x - 1e-9, -1, 1),
    ("LAMBDA(x, 1E+6*(x-12345.678))", lambda x: 1e6 * (x - 12345.678), 0, 1e5),
]

# (LAMBDA text, Python function, guess) for root_scalar's secant method.
GUESSES = [
    ("LAMBDA(x, x^2-2)", lambda x: x**2 - 2, 1),
    ("LAMBDA(x, COS(x)-x)", lambda x: math.cos(x) - x, 1),
    ("LAMBDA(x, x^3-2*x-5)", lambda x: x**3 - 2 * x - 5, 2),
    ("LAMBDA(x, EXP(x)-10)", lambda x: math.exp(x) - 10, 0),
    ("LAMBDA(x, ATAN(x-3))", lambda x: math.atan(x - 3), 2.5),
    ("LAMBDA(x, x^2-2)", lambda x: x**2 - 2, -3),
    ("LAMBDA(x, 2*x-1)", lambda x: 2 * x - 1, 0),
]

# (LAMBDA text, numpy function, first derivative, second derivative, points).
DERIVATIVES = [
    ("LAMBDA(x, SIN(x))", np.sin, np.cos, lambda x: -np.sin(x), [0, 1, 2.5, 10]),
    ("LAMBDA(x, EXP(x))", np.exp, np.exp, np.exp, [-3, 0, 1, 5]),
    ("LAMBDA(x, LN(x))", np.log, lambda x: 1 / x, lambda x: -1 / x**2, [0.75, 1, 3, 100]),
    ("LAMBDA(x, x^3-2*x)", lambda x: x**3 - 2 * x, lambda x: 3 * x**2 - 2, lambda x: 6 * x, [-2, 0, 0.5, 4]),
    ("LAMBDA(x, ATAN(x))", np.arctan, lambda x: 1 / (1 + x**2), lambda x: -2 * x / (1 + x**2) ** 2, [-1, 0, 2]),
    ("LAMBDA(x, EXP(-(x^2)))", lambda x: np.exp(-(x**2)), lambda x: -2 * x * np.exp(-(x**2)), lambda x: (4 * x**2 - 2) * np.exp(-(x**2)), [0, 0.5, 1.5]),
    ("LAMBDA(x, SQRT(x))", np.sqrt, lambda x: 0.5 / np.sqrt(x), lambda x: -0.25 * x**-1.5, [1, 4, 9]),
    ("LAMBDA(x, 1/(1+x^2))", lambda x: 1 / (1 + x**2), lambda x: -2 * x / (1 + x**2) ** 2, lambda x: (6 * x**2 - 2) / (1 + x**2) ** 3, [0, 1, 3]),
]


def limit(value):
    return {"inf": math.inf, "-inf": -math.inf}.get(value, value) if isinstance(value, str) else value


def written(value):
    return f'"{value}"' if isinstance(value, str) else repr(value)


def integral_cases():
    for text, f, lower, upper in INTEGRALS:
        value, abserr, info = quad(f, limit(lower), limit(upper), full_output=1)[:3]
        formula = f"=INTEGRATE({text}, {written(lower)}, {written(upper)})"
        yield {"formula": formula, "value": value, "abserr": abserr, "pieces": info["last"]}


def root_cases():
    for text, f, lower, upper in BRACKETS:
        formula = f"=ROOT({text}, {lower!r}, {upper!r})"
        try:
            root = brentq(f, lower, upper)
        except RuntimeError:  # no convergence in 100 iterations: the engine answers #NUM!
            yield {"formula": formula, "root": None, "tolerance": 0}
            continue
        yield {"formula": formula, "root": root, "tolerance": 2e-12 + 4 * np.finfo(float).eps * abs(root)}
    for text, f, guess in GUESSES:
        found = root_scalar(f, x0=guess, method="secant")
        assert found.converged and found.method == "secant", text
        yield {"formula": f"=ROOT({text}, {guess!r})", "root": found.root, "tolerance": 1.48e-8}


def finite(value):
    """A number JSON can hold: scipy's nan (where it fails) as null."""
    return float(value) if np.isfinite(value) else None


def derivative_cases():
    for text, f, first, second, points in DERIVATIVES:
        for x in points:
            found = derivative(f, float(x))
            yield {"formula": f"=DERIVATIVE({text}, {x!r})", "value": finite(found.df), "error": finite(found.error), "exact": float(first(x)), "success": bool(found.success)}
            curvature = hessian(lambda v: f(v[0]), np.array([float(x)]))
            yield {"formula": f"=DERIVATIVE({text}, {x!r}, 2)", "value": finite(curvature.ddf[0][0]), "error": finite(curvature.error[0][0]), "exact": float(second(x)), "success": bool(curvature.success[0][0])}


cases = {"integrate": list(integral_cases()), "root": list(root_cases()), "derivative": list(derivative_cases())}
OUT.write_text(json.dumps(allow_nan=False, obj={"cases": [{"kind": kind, **case} for kind, group in cases.items() for case in group]}, indent=1) + "\n")
print(f"wrote {sum(map(len, cases.values()))} cases to {OUT}")
