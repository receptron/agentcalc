# /// script
# requires-python = ">=3.11"
# dependencies = ["sympy==1.14.0"]
# ///
"""Reference answers for DERIV.TEXT and TAYLOR, from sympy 1.14.0.

Writes tests/engine/fixtures/symbolic-reference.json, which tests/engine/test_symbolicCalculus.ts compares the
engine against. Each case is a LAMBDA body in Excel's syntax beside the same function in sympy's, with:
- `derivatives`: for orders 1 to 3, sympy's `diff` evaluated at each point (null where it has no finite
  real value); the test re-enters DERIV.TEXT's text as a LAMBDA and evaluates it at the same points;
- `taylor`: the coefficients of `series(f, x, x0, n).removeO()` at x0, f⁽ᵏ⁾(x0)/k! for k = 0 … n.
Excel's unary minus binds before ^, so a negated power is written -(x^2) in the bodies.
Regenerate with:  uv run tests/tools/generate_symbolic_reference.py
"""

import json
from pathlib import Path

import sympy as sp

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "symbolic-reference.json"
x = sp.Symbol("x", real=True)
ORDERS = (1, 2, 3)
TAYLOR_ORDER = 6

# (Excel body over x, sympy expression, points for the derivatives, x0 for the Taylor coefficients or None)
CASES = [
    ("x^2", x**2, [-1.5, 0.5, 2], 1),
    ("3*x^4 - 2*x + 7", 3 * x**4 - 2 * x + 7, [-1, 0.25, 3], 0),
    ("x^3*SIN(x)", x**3 * sp.sin(x), [-2, 0.7, 1.9], 0.5),
    ("EXP(-(x^2))", sp.exp(-(x**2)), [-1, 0.3, 1.2], 0),
    ("LN(x)/x", sp.log(x) / x, [0.5, 1, 3], 2),
    ("SQRT(1 + x^2)", sp.sqrt(1 + x**2), [-2, 0, 1.5], 0),
    ("x^x", x**x, [0.5, 1, 2], 1),
    ("1/(1 + x)", 1 / (1 + x), [-0.5, 0.5, 4], 0),
    ("TAN(x)", sp.tan(x), [-1, 0.2, 1.3], 0),
    ("ATAN(x)", sp.atan(x), [-3, 0, 0.5], 0),
    ("ASIN(x/2)", sp.asin(x / 2), [-1, 0.3, 1.5], 0),
    ("ACOS(x)", sp.acos(x), [-0.5, 0.1, 0.9], 0.2),
    ("SINH(x)*COSH(2*x)", sp.sinh(x) * sp.cosh(2 * x), [-1, 0.4, 1], 0),
    ("TANH(x)", sp.tanh(x), [-1, 0.5, 2, 400, -700], 0),
    ("ASINH(x)", sp.asinh(x), [-2, 0, 3], 0),
    ("ACOSH(x)", sp.acosh(x), [1.5, 2, 5], 2),
    ("ATANH(x)", sp.atanh(x), [-0.5, 0, 0.8], 0),
    ("COT(x)", sp.cot(x), [0.5, 1, 2.5], 1),
    ("SEC(x)", sp.sec(x), [-1, 0, 0.7], 0),
    ("CSC(x)", sp.csc(x), [0.5, 1.5, 3], 1),
    ("LOG10(x)", sp.log(x, 10), [0.5, 2, 30], 1),
    ("LOG(x, 2)", sp.log(x, 2), [0.5, 2, 30], 4),
    ("LOG(8, x)", sp.log(8) / sp.log(x), [0.5, 2, 30], 2),
    ("POWER(x, 2.5)", x**2.5, [0.5, 2, 9], 1),
    ("2^x", 2**x, [-1, 0, 3], 0),
    ("EXP(SIN(x))", sp.exp(sp.sin(x)), [-1, 0, 2], 0),
    ("COS(x)^2 + SIN(x)^2", sp.cos(x) ** 2 + sp.sin(x) ** 2, [-1, 0.5, 2], 0.3),
    ("x*ABS(x)", x * sp.Abs(x), [-2, -0.5, 1.5], 1),
    ("ABS(x - 1)", sp.Abs(x - 1), [-2, 0.5, 3], 3),
    ("IF(x > 0, x^2, -(x^3))", sp.Piecewise((x**2, x > 0), (-(x**3), True)), [-1, 0.5, 2], 1),
    ("(x^2 - 1)/(x^2 + 1)", (x**2 - 1) / (x**2 + 1), [-1, 0, 2], 0),
    ("x/(1 + EXP(-x))", x / (1 + sp.exp(-x)), [-2, 0, 2], 0),
    ("-x^2", x**2, [-1, 0.5, 2], -1),
    ("PI()*x^2", sp.pi * x**2, [0.5, 1, 2], 1),
]


def finite(value):
    number = complex(sp.N(value, 30, maxn=2000))
    return float(number.real) if abs(number.imag) < 1e-300 and number.real == number.real and abs(number.real) != float("inf") else None


def derivatives(f, points):
    return {str(order): [finite(sp.diff(f, x, order).subs(x, p)) for p in points] for order in ORDERS}


def taylor(f, x0):
    if x0 is None:
        return None
    shifted = sp.series(f, x, x0, TAYLOR_ORDER + 1).removeO()
    polynomial = sp.Poly(sp.expand(shifted.subs(x, x + x0)), x)
    return [finite(polynomial.coeff_monomial(x**k)) for k in range(TAYLOR_ORDER + 1)]


def case(body, f, points, x0):
    return {"body": body, "points": points, "derivatives": derivatives(f, points), "x0": x0, "taylor": taylor(f, x0)}


OUT.write_text(json.dumps({"taylorOrder": TAYLOR_ORDER, "cases": [case(*row) for row in CASES]}, indent=1, allow_nan=False) + "\n")
print(f"wrote {len(CASES)} cases to {OUT}")
