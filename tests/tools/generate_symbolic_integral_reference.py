# /// script
# requires-python = ">=3.11"
# dependencies = ["sympy==1.14.0", "scipy==1.18.1", "numpy==2.5.5", "mpmath==1.3.0"]
# ///
"""Reference answers for INTEG.TEXT, from sympy 1.14.0's integrate, checked against scipy 1.18.1's quad.

Writes tests/engine/fixtures/symbolic-integral-reference.json, which tests/engine/test_symbolicIntegral.ts
compares the engine against. Each case is a LAMBDA body in Excel's syntax beside the same function in sympy's,
with intervals [a, b] inside its domain and F(b) − F(a) for sympy's antiderivative F, worked to 30 digits.
Two antiderivatives differ by a constant on an interval, so the test compares these differences, not text.
Each difference is checked against quad's integral of f; a case where they disagree past AGREEMENT stops the
script. Excel's unary minus binds before ^, so a negated power is written -(x^2) in the bodies.
Regenerate with:  uv run tests/tools/generate_symbolic_integral_reference.py
"""

import json
from pathlib import Path

import sympy as sp
from scipy.integrate import quad

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "symbolic-integral-reference.json"
x = sp.Symbol("x", real=True)
AGREEMENT = 1e-9
DIGITS = 30

# (Excel body over x, sympy expression, intervals inside the domain)
CASES = [
    ("x*EXP(2*x)", x * sp.exp(2 * x), [(-1, 1), (0, 2)]),
    ("3*x^2 - 2*x + 5", 3 * x**2 - 2 * x + 5, [(-1, 2), (0.5, 3)]),
    ("7", sp.Integer(7), [(-2, 1)]),
    ("x^-1", 1 / x, [(1, 3), (-3, -0.5)]),
    ("1/(2*x + 3)", 1 / (2 * x + 3), [(0, 2), (-5, -2)]),
    ("(3*x - 1)^5", (3 * x - 1) ** 5, [(-1, 1)]),
    ("(2*x + 1)^-2", (2 * x + 1) ** -2, [(0, 3)]),
    ("x^2.5", x**2.5, [(0.5, 2)]),
    ("x^(1/3)", x ** sp.Rational(1, 3), [(0.5, 4)]),
    ("SQRT(4*x + 1)", sp.sqrt(4 * x + 1), [(0, 2)]),
    ("2^x", 2**x, [(-1, 3)]),
    ("3^(2*x - 1)", 3 ** (2 * x - 1), [(0, 1)]),
    ("EXP(-x/2)", sp.exp(-x / 2), [(0, 4)]),
    ("SIN(3*x)", sp.sin(3 * x), [(0, 1), (-2, 0.5)]),
    ("COS(2*x + 1)", sp.cos(2 * x + 1), [(0, 2)]),
    ("SINH(x/3)", sp.sinh(x / 3), [(-1, 2)]),
    ("COSH(2 - x)", sp.cosh(2 - x), [(0, 3)]),
    ("5*EXP(x) - 3*COS(x)/2 + x", 5 * sp.exp(x) - sp.Rational(3, 2) * sp.cos(x) + x, [(-1, 1)]),
    ("x^2*SIN(x)", x**2 * sp.sin(x), [(0, 3)]),
    ("SIN(x)*x", sp.sin(x) * x, [(-1, 2)]),
    ("(x^3 - x)*COS(2*x)", (x**3 - x) * sp.cos(2 * x), [(-1, 1.5)]),
    ("x*SINH(x)", x * sp.sinh(x), [(0, 2)]),
    ("x^4*EXP(-x)", x**4 * sp.exp(-x), [(0, 5)]),
    ("(2*x + 1)^2*COSH(x)", (2 * x + 1) ** 2 * sp.cosh(x), [(-1, 1)]),
    ("x^3*EXP(x/2 - 1)", x**3 * sp.exp(x / 2 - 1), [(-2, 2)]),
    ("1/(x^2 - 1)", 1 / (x**2 - 1), [(2, 4), (-0.5, 0.5)]),
    ("(x^3 + 1)/(x^2 + 1)", (x**3 + 1) / (x**2 + 1), [(-1, 2)]),
    ("1/(x^2 + x + 1)", 1 / (x**2 + x + 1), [(-2, 2)]),
    ("(2*x + 3)/(x^2 - 2)", (2 * x + 3) / (x**2 - 2), [(2, 3), (-1, 1)]),
    ("1/(x*(x + 1)^2)", 1 / (x * (x + 1) ** 2), [(1, 2)]),
    ("x/((x - 1)*(x^2 + 4))", x / ((x - 1) * (x**2 + 4)), [(2, 3)]),
    ("1/(-2 - x^2)", 1 / (-2 - x**2), [(-1, 3)]),
    ("(x^2 + 1)/(x^4 - 1)", (x**2 + 1) / (x**4 - 1), [(2, 3)]),
    ("(x^4 + 2*x)/(3*x^2 - 2*x + 5)", (x**4 + 2 * x) / (3 * x**2 - 2 * x + 5), [(-1, 2)]),
    ("1/(x^2 - x - 1)", 1 / (x**2 - x - 1), [(2, 4)]),
    ("1/(x^3 + 2)", 1 / (x**3 + 2), [(0, 1), (-3, -2)]),
    ("1/(x^4 + 1)", 1 / (x**4 + 1), [(-1, 2)]),
    ("1/(x^4 - 2)", 1 / (x**4 - 2), [(-1, 1), (2, 3)]),
    ("x/(2*x^5 - 3)", x / (2 * x**5 - 3), [(-1, 0.5)]),
    ("1/((x + 1)*(x^3 + 2))", 1 / ((x + 1) * (x**3 + 2)), [(0, 1)]),
    ("1/(x^7 + 1)", 1 / (x**7 + 1), [(0, 2)]),
    ("2/(1 + x)^3 + 1/x^2", 2 / (1 + x) ** 3 + 1 / x**2, [(1, 2)]),
    ("1/(x^2 + 1)^2", 1 / (x**2 + 1) ** 2, [(-1, 2)]),
    ("(x + 3)/(x^2 + x + 1)^3", (x + 3) / (x**2 + x + 1) ** 3, [(-2, 1)]),
    ("1/(x^2 - 2)^2", 1 / (x**2 - 2) ** 2, [(2, 3)]),
    ("(x^3 - 1)/(x^2 + 4)^2/(x + 1)", (x**3 - 1) / (x**2 + 4) ** 2 / (x + 1), [(0, 2)]),
    ("0.5*x - 0.25*x^2", sp.Rational(1, 2) * x - sp.Rational(1, 4) * x**2, [(0, 1)]),
    ("LN(x)", sp.log(x), [(0.5, 3)]),
    ("x*LN(x)", x * sp.log(x), [(1, 4), (0.1, 1)]),
    ("(x^2 - 3*x + 1)*LN(2*x + 1)", (x**2 - 3 * x + 1) * sp.log(2 * x + 1), [(0, 2)]),
    ("LN(3 - x/2)", sp.log(3 - x / 2), [(-2, 4)]),
    ("x^2*LOG(x, 2)", x**2 * sp.log(x, 2), [(1, 3)]),
    ("LOG(x)", sp.log(x, 10), [(0.5, 5)]),
    ("x*LOG10(3*x)", x * sp.log(3 * x, 10), [(1, 2)]),
    ("ATAN(x)", sp.atan(x), [(-1, 2)]),
    ("x*ATAN(2*x - 1)", x * sp.atan(2 * x - 1), [(-1, 1)]),
    ("x^3*ATAN(x/3)", x**3 * sp.atan(x / 3), [(0, 2)]),
    ("ATANH(x/2)", sp.atanh(x / 2), [(-1, 1.5)]),
    ("(x + 1)*ATANH(2*x - 1)", (x + 1) * sp.atanh(2 * x - 1), [(0.1, 0.9)]),
    ("ASIN(x)", sp.asin(x), [(-0.5, 0.9)]),
    ("x^2*ASIN(2*x + 0.5)", x**2 * sp.asin(2 * x + sp.Rational(1, 2)), [(-0.7, 0.2)]),
    ("x*ACOS(x)", x * sp.acos(x), [(-0.9, 0.9)]),
    ("ACOS(x/3)", sp.acos(x / 3), [(-2, 2)]),
    ("x^2*ASINH(2*x)", x**2 * sp.asinh(2 * x), [(-1, 2)]),
    ("ASINH(x - 1)", sp.asinh(x - 1), [(0, 3)]),
    # sympy leaves these acosh calls unintegrated, so they are given as their logarithms ln(u + √(u² − 1)), equal on u ≥ 1.
    ("ACOSH(x)", sp.log(x + sp.sqrt(x**2 - 1)), [(1.2, 3)]),
    ("ACOSH(2*x)", sp.log(2 * x + sp.sqrt(4 * x**2 - 1)), [(0.6, 2)]),
    ("ACOSH(x/2)", sp.log(x / 2 + sp.sqrt(x**2 / 4 - 1)), [(2.5, 5)]),
    ("5*LN(x) - ATAN(x)/2", 5 * sp.log(x) - sp.atan(x) / 2, [(1, 2)]),
    ("EXP(x)*SIN(x)", sp.exp(x) * sp.sin(x), [(-1, 2)]),
    ("EXP(x)*COS(x)", sp.exp(x) * sp.cos(x), [(0, 3)]),
    ("COS(3*x)*EXP(2*x)", sp.cos(3 * x) * sp.exp(2 * x), [(-1, 1)]),
    ("EXP(-x/2)*SIN(4*x + 1)", sp.exp(-x / 2) * sp.sin(4 * x + 1), [(0, 5)]),
    ("3*EXP(1 - x)*SIN(x/2 + 1)", 3 * sp.exp(1 - x) * sp.sin(x / 2 + 1), [(-2, 2)]),
    ("SIN(2 - 3*x)*EXP(0.5*x)", sp.sin(2 - 3 * x) * sp.exp(x / 2), [(-1, 3)]),
    ("EXP(2*x - 1)*COS(x/3)/4", sp.exp(2 * x - 1) * sp.cos(x / 3) / 4, [(0, 1)]),
    ("x^2 + EXP(x)*SIN(2*x)", x**2 + sp.exp(x) * sp.sin(2 * x), [(-1, 1)]),
    ("x^19*EXP(x)", x**19 * sp.exp(x), [(5, 6)]),
    ("x^20*COS(x/2)", x**20 * sp.cos(x / 2), [(30, 31)]),
    ("(x^18 - x)*SINH(2*x + 1)", (x**18 - x) * sp.sinh(2 * x + 1), [(2, 3)]),
    ("SIN(x)*SINH(x)", sp.sin(x) * sp.sinh(x), [(-1, 2)]),
    ("COSH(2*x + 1)*COS(3*x)", sp.cosh(2 * x + 1) * sp.cos(3 * x), [(-2, 1)]),
    ("SINH(x/2)*COS(x - 1)", sp.sinh(x / 2) * sp.cos(x - 1), [(0, 4)]),
    ("x*COSH(x)*SIN(2*x)", x * sp.cosh(x) * sp.sin(2 * x), [(-1, 1.5)]),
    ("(x^2 - 1)*SIN(x/3)*SINH(1 - x)", (x**2 - 1) * sp.sin(x / 3) * sp.sinh(1 - x), [(-2, 2)]),
    ("SIN(x)^2", sp.sin(x) ** 2, [(0, 3), (-2, 1)]),
    ("COS(2*x + 1)^3", sp.cos(2 * x + 1) ** 3, [(-1, 2)]),
    ("SIN(x)*COS(x)", sp.sin(x) * sp.cos(x), [(0, 2)]),
    ("SIN(2*x)*SIN(3*x)", sp.sin(2 * x) * sp.sin(3 * x), [(-1, 1.5)]),
    ("SIN(x)^2*COS(x)^3", sp.sin(x) ** 2 * sp.cos(x) ** 3, [(0, 4)]),
    ("COS(x)*COS(x + 1)", sp.cos(x) * sp.cos(x + 1), [(-2, 2)]),
    ("POWER(SIN(x/2), 4)", sp.sin(x / 2) ** 4, [(0, 5)]),
    ("3*SIN(x - 1)*COS(0.5*x + 1)", 3 * sp.sin(x - 1) * sp.cos(x / 2 + 1), [(-1, 3)]),
    ("COS(3*x)^2*SIN(x)", sp.cos(3 * x) ** 2 * sp.sin(x), [(0, 2)]),
    ("SIN(x)^5 - COS(x)^4/2", sp.sin(x) ** 5 - sp.cos(x) ** 4 / 2, [(-1, 2)]),
    ("x*EXP(x)*SIN(x)", x * sp.exp(x) * sp.sin(x), [(-1, 2)]),
    ("(x^2 + 1)*EXP(-x)*COS(2*x)", (x**2 + 1) * sp.exp(-x) * sp.cos(2 * x), [(0, 3)]),
    ("COS(x/2 + 1)*x^3*EXP(x/3)", sp.cos(x / 2 + 1) * x**3 * sp.exp(x / 3), [(-2, 1)]),
    ("x*SIN(x)^2", x * sp.sin(x) ** 2, [(0, 3)]),
    ("(x^2 - 1)*SIN(x)*COS(x)", (x**2 - 1) * sp.sin(x) * sp.cos(x), [(-1, 2)]),
    ("x*COS(x)*COS(x + 1)", x * sp.cos(x) * sp.cos(x + 1), [(0, 2)]),
    ("(2*x - 3)*COS(3*x)^3", (2 * x - 3) * sp.cos(3 * x) ** 3, [(-1, 1)]),
    ("SIN(2*x)*x^2*SIN(x - 1)/4", sp.sin(2 * x) * x**2 * sp.sin(x - 1) / 4, [(0, 2.5)]),
    ("SINH(x)^2", sp.sinh(x) ** 2, [(0, 3), (-2, 1)]),
    ("COSH(2*x + 1)^3", sp.cosh(2 * x + 1) ** 3, [(-1, 0.5)]),
    ("SINH(x)*COSH(x)", sp.sinh(x) * sp.cosh(x), [(-1, 2)]),
    ("SINH(2*x)*SINH(3*x)", sp.sinh(2 * x) * sp.sinh(3 * x), [(-1, 1.5)]),
    ("COSH(x)*COSH(x + 1)", sp.cosh(x) * sp.cosh(x + 1), [(-2, 2)]),
    ("POWER(SINH(x/2), 4)", sp.sinh(x / 2) ** 4, [(0, 3)]),
    ("SINH(x - 1)^2*COSH(0.5*x)^3", sp.sinh(x - 1) ** 2 * sp.cosh(x / 2) ** 3, [(-1, 2)]),
    ("x*SINH(x)^2", x * sp.sinh(x) ** 2, [(0, 2)]),
    ("(x^2 - 1)*SINH(x)*COSH(2*x)", (x**2 - 1) * sp.sinh(x) * sp.cosh(2 * x), [(-1, 1.5)]),
    ("COSH(x - 1)*x*COSH(x + 1)", sp.cosh(x - 1) * x * sp.cosh(x + 1), [(-1, 2)]),
    ("TAN(x)", sp.tan(x), [(-1, 1.5), (2, 4)]),
    ("COT(2*x + 1)", sp.cot(2 * x + 1), [(0, 1), (1.5, 2.5)]),
    ("SEC(x/3)", sp.sec(x / 3), [(-4, 4.5)]),
    ("SEC(x)", sp.sec(x), [(-1.57, 1.5)]),
    ("CSC(-x)", sp.csc(-x), [(-3, -0.25)]),
    ("TANH(2*x)", sp.tanh(2 * x), [(-2, 3)]),
    ("TANH(x/2)", sp.tanh(x / 2), [(-40, 60)]),
    ("3*TAN(x) - SEC(2*x)", 3 * sp.tan(x) - sp.sec(2 * x), [(-0.7, 0.7)]),
    ("COT(x)/2 + CSC(x)", sp.cot(x) / 2 + sp.csc(x), [(0.5, 3)]),
    ("TAN(x)^2", sp.tan(x) ** 2, [(-1, 1.5), (2, 4)]),
    # sympy 1.14.0 leaves sec(2*x + 1)**2 unintegrated; 1/cos(2*x + 1)**2 is the same function, and quad checks it.
    ("SEC(2*x + 1)^2", 1 / sp.cos(2 * x + 1) ** 2, [(-1, 0.25)]),
    ("SEC(2*x)^2", sp.sec(2 * x) ** 2, [(-0.7, 0.7)]),
    ("CSC(x/3)^2", sp.csc(x / 3) ** 2, [(0.5, 9)]),
    ("POWER(COT(-x), 2)", sp.cot(-x) ** 2, [(-3, -0.5)]),
    ("3*TAN(x)^2 - SEC(x)^2/2", 3 * sp.tan(x) ** 2 - sp.sec(x) ** 2 / 2, [(-1.4, 1.4)]),
    ("TANH(x)^2", sp.tanh(x) ** 2, [(-3, 4)]),
    ("TANH(2*x + 1)^2", sp.tanh(2 * x + 1) ** 2, [(-2, 3)]),
    ("x*SEC(x)^2", x * sp.sec(x) ** 2, [(-1.4, 1.4)]),
    ("(2*x + 3)*SEC(2*x)^2", (2 * x + 3) * sp.sec(2 * x) ** 2, [(-0.7, 0.7)]),
    # As above, sympy 1.14.0 leaves these sec² forms unintegrated and integrates the 1/cos² ones.
    ("(2*x + 3)*SEC(2*x + 1)^2", (2 * x + 3) / sp.cos(2 * x + 1) ** 2, [(-1, 0.25)]),
    ("x/2*SEC(x/3)^2", x / 2 / sp.cos(x / 3) ** 2, [(-4, 4.5)]),
    ("x*CSC(x)^2", x * sp.csc(x) ** 2, [(0.2, 3)]),
    ("x*SEC(x)*TAN(x)", x * sp.sec(x) * sp.tan(x), [(-1.4, 1.4)]),
    ("TAN(3*x)*SEC(3*x)*(x - 1)", sp.tan(3 * x) * sp.sec(3 * x) * (x - 1), [(-0.5, 0.5)]),
    ("x*CSC(x)*COT(x)", x * sp.csc(x) * sp.cot(x), [(0.2, 3)]),
    ("SEC(x)*TAN(x)", sp.sec(x) * sp.tan(x), [(-1.4, 1.4)]),
    ("CSC(2*x)*COT(2*x)", sp.csc(2 * x) * sp.cot(2 * x), [(0.1, 1.5)]),
    # Whole powers from 3 by the reduction formulas; sympy is given 1/cos and 1/sin where it leaves sec and csc powers.
    ("TAN(x)^3", sp.tan(x) ** 3, [(-1, 1.2), (2, 4)]),
    ("TAN(2*x + 1)^4", sp.tan(2 * x + 1) ** 4, [(-1, 0.2)]),
    ("COT(x)^3", sp.cot(x) ** 3, [(0.5, 2.5)]),
    ("POWER(COT(x/3), 5)", sp.cot(x / 3) ** 5, [(1, 4)]),
    ("SEC(x)^3", 1 / sp.cos(x) ** 3, [(-1, 1.2)]),
    ("SEC(x/2)^4", 1 / sp.cos(x / 2) ** 4, [(-2, 2.5)]),
    ("CSC(x)^3", 1 / sp.sin(x) ** 3, [(0.5, 2.5)]),
    ("CSC(2*x - 1)^6", 1 / sp.sin(2 * x - 1) ** 6, [(0.8, 1.9)]),
    ("TANH(x)^3", sp.tanh(x) ** 3, [(-2, 3)]),
    ("TANH(2*x - 1)^4", sp.tanh(2 * x - 1) ** 4, [(-1, 2)]),
    ("3*TAN(x)^5 - SEC(x)^5/2", 3 * sp.tan(x) ** 5 - 1 / (2 * sp.cos(x) ** 5), [(-1, 1)]),
    # Substitution t = g(x) for a polynomial g of degree 2 or more, the rest of the product a constant times g'.
    ("x*EXP(x^2)", x * sp.exp(x**2), [(-1, 1.5), (0, 2)]),
    ("(2*x + 1)*COS(x^2 + x)", (2 * x + 1) * sp.cos(x**2 + x), [(-2, 1)]),
    ("x^2*SIN(x^3)", x**2 * sp.sin(x**3), [(-1, 1.2)]),
    ("SINH(x^2)*3*x", sp.sinh(x**2) * 3 * x, [(-1, 2)]),
    ("x*COSH(1 - x^2)", x * sp.cosh(1 - x**2), [(-1.5, 1)]),
    ("x*SQRT(x^2 + 1)", x * sp.sqrt(x**2 + 1), [(-2, 3)]),
    ("x^2*POWER(x^3 + 1, 1/3)", x**2 * sp.cbrt(x**3 + 1), [(0, 2)]),
    ("(x^2 + 1)^-1.5*x", (x**2 + 1) ** sp.Rational(-3, 2) * x, [(-2, 3)]),
    ("x/SQRT(1 - x^2)", x / sp.sqrt(1 - x**2), [(-0.9, 0.5)]),
    ("(4*x - 2)/(x^2 - x + 3)^(1/3)", (4 * x - 2) / sp.cbrt(x**2 - x + 3), [(-1, 2)]),
    ("x^3/(x^4 + 1)", x**3 / (x**4 + 1), [(-1, 2)]),
    ("x^3*(x^4 + 2)^-2", x**3 * (x**4 + 2) ** -2, [(-1, 2)]),
    ("x*2^(x^2)", x * 2 ** (x**2), [(-1, 1.5)]),
    ("x*TAN(x^2)", x * sp.tan(x**2), [(-1, 1.1)]),
    ("x*TANH(x^2 - 1)", x * sp.tanh(x**2 - 1), [(-2, 1.5)]),
    ("x*COT(x^2)", x * sp.cot(x**2), [(0.5, 1.5)]),
    ("x*SEC(x^2)", x * sp.sec(x**2), [(-1, 1.1)]),
    ("x*CSC(x^2)", x * sp.csc(x**2), [(0.5, 1.5)]),
    # A polynomial times or over the square root of a quadratic: R·√q plus a multiple of ∫dx/√q.
    ("SQRT(1 - x^2)", sp.sqrt(1 - x**2), [(-0.9, 0.7)]),
    ("1/SQRT(1 - x^2)", 1 / sp.sqrt(1 - x**2), [(-0.9, 0.7)]),
    ("SQRT(x^2 + 1)", sp.sqrt(x**2 + 1), [(-2, 3)]),
    ("x^2*SQRT(x^2 + 1)", x**2 * sp.sqrt(x**2 + 1), [(-2, 1.5)]),
    ("1/SQRT(x^2 + x + 1)", 1 / sp.sqrt(x**2 + x + 1), [(-3, 2)]),
    ("(x^2 + 1)/SQRT(2*x^2 + 3)", (x**2 + 1) / sp.sqrt(2 * x**2 + 3), [(-1, 2)]),
    ("SQRT(x^2 - 1)", sp.sqrt(x**2 - 1), [(1.2, 3), (-3, -1.5)]),
    ("x/SQRT(x^2 - 4) + 1/SQRT(x^2 - 4)", (x + 1) / sp.sqrt(x**2 - 4), [(2.5, 4)]),
    ("x^3/SQRT(3 + 2*x - x^2)", x**3 / sp.sqrt(3 + 2 * x - x**2), [(-0.5, 2.5)]),
    ("POWER(4 - x^2, 0.5)*(x + 1)", sp.sqrt(4 - x**2) * (x + 1), [(-1.5, 1.8)]),
    ("(x^2 + 2*x + 5)^(-1/2)*x", x / sp.sqrt(x**2 + 2 * x + 5), [(-3, 2)]),
]


def antiderivative_difference(f, a, b):
    """F(b) − F(a) for sympy's antiderivative F, to DIGITS digits; its real part, as sympy writes LN(ABS(u)) as log(u)."""
    big_f = sp.integrate(f, x)
    if big_f.has(sp.Integral):
        raise ValueError(f"sympy leaves {f} unintegrated")
    difference = sp.N(big_f.subs(x, sp.nsimplify(b)) - big_f.subs(x, sp.nsimplify(a)), DIGITS)
    return float(sp.re(difference))


def checked(body, f, a, b):
    value = antiderivative_difference(f, a, b)
    numeric, _ = quad(sp.lambdify(x, f, "math"), a, b, epsabs=1e-13, epsrel=1e-13)
    if abs(value - numeric) > AGREEMENT * max(1.0, abs(value)):
        raise ValueError(f"{body} on [{a}, {b}]: sympy {value} vs quad {numeric}")
    return [a, b, value]


def case(body, f, intervals):
    return {"body": body, "intervals": [checked(body, f, a, b) for a, b in intervals]}


OUT.write_text(json.dumps({"cases": [case(*row) for row in CASES]}, indent=1, allow_nan=False) + "\n")
