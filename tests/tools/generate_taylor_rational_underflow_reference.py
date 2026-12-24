# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference Taylor coefficients for tests/engine/test_taylorRationalUnderflow.ts: random formulas built of +, -, *, /
and negation over x and literals from 1E-300 to 1E300, expanded at points from 0 to 1E-100, where terms of the double
recurrences fall below the smallest normal double.

Each series is worked in mpmath at PRECISION_DIGITS digits, enough to keep every term of a formula whose values span
the literals' range, from the doubles the literals round to. Beside each coefficient goes its scale: the same recurrence
over absolute values (a quotient's divided by its divisor's true start), which bounds every term the coefficient sums,
so a route that keeps its terms to a relative error is within that error of the scale. Cases whose scale passes the
largest double, or whose divisor starts at 0, are drawn again.

Writes tests/engine/fixtures/taylor-rational-underflow-reference.json.
Regenerate with:  uv run tests/tools/generate_taylor_rational_underflow_reference.py && yarn format
"""

import ast
import json
import random
import sys
from pathlib import Path

import mpmath

PRECISION_DIGITS = 4000
mpmath.mp.dps = PRECISION_DIGITS

SEED = 618
CASES = 300
MOST_DEPTH = 3
POINTS = ["0", "1E-200", "1E-160", "1E-120", "1E-100", "-1E-150"]
LITERAL_DECADES = range(-300, 301, 20)
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "taylor-rational-underflow-reference.json"


class Undefined(Exception):
    """A divisor whose series starts at 0."""


def leaf(rng):
    draw = rng.random()
    if draw < 0.4:
        return "x"
    if draw < 0.8:
        return f"1E{rng.choice(LITERAL_DECADES)}"
    return str(rng.randint(1, 3))


def formula(rng, depth):
    if depth == 0 or rng.random() < 0.25:
        return leaf(rng)
    if rng.random() < 0.1:
        return f"-({formula(rng, depth - 1)})"
    operator = rng.choice("+-*/")
    return f"({formula(rng, depth - 1)}){operator}({formula(rng, depth - 1)})"


def constant(value, length):
    return [mpmath.mpf(value)] + [mpmath.mpf(0)] * (length - 1)


def product(a, b):
    return [mpmath.fsum(a[j] * b[k - j] for j in range(k + 1)) for k in range(len(a))]


def quotient(a, b, divisor_start):
    q = []
    for k in range(len(a)):
        q.append((a[k] - mpmath.fsum(b[j] * q[k - j] for j in range(1, k + 1))) / divisor_start)
    return q


def combined(operator, left, right):
    """The (series, scale) pair of an operation on two (series, scale) pairs."""
    (a, sa), (b, sb) = left, right
    if operator == "+":
        return [x + y for x, y in zip(a, b)], [x + y for x, y in zip(sa, sb)]
    if operator == "-":
        return [x - y for x, y in zip(a, b)], [x + y for x, y in zip(sa, sb)]
    if operator == "*":
        return product(a, b), product(sa, sb)
    if b[0] == 0:
        raise Undefined
    start = abs(b[0])
    return quotient(a, b, b[0]), quotient(sa, [-s for s in sb], start)


def series_of(text, point, length):
    """Evaluates the formula text over (series, scale) pairs with Python's own parser."""

    def visit(node):
        if isinstance(node, ast.Name):
            return [point, mpmath.mpf(1)] + [mpmath.mpf(0)] * (length - 2), [abs(point), mpmath.mpf(1)] + [mpmath.mpf(0)] * (length - 2)
        if isinstance(node, ast.Constant):
            return constant(float(node.value), length), constant(abs(float(node.value)), length)
        if isinstance(node, ast.UnaryOp):
            series, scale = visit(node.operand)
            return [-c for c in series], scale
        operator = {ast.Add: "+", ast.Sub: "-", ast.Mult: "*", ast.Div: "/"}[type(node.op)]
        return combined(operator, visit(node.left), visit(node.right))

    return visit(ast.parse(text.replace("E", "e"), mode="eval").body)


def as_double(value):
    rounded = float(value)
    return rounded if abs(rounded) != float("inf") else None


def case(rng):
    text = formula(rng, MOST_DEPTH)
    if "x" not in text:
        return None
    point_text = rng.choice(POINTS)
    order = rng.randint(1, 3)
    try:
        series, scale = series_of(text, mpmath.mpf(float(point_text)), order + 1)
    except Undefined:
        return None
    reference, bound = [as_double(c) for c in series], [as_double(s) for s in scale]
    if None in reference or None in bound:
        return None
    return {"formula": f"=TAYLOR(LAMBDA(x,{text}),{point_text},{order})", "reference": reference, "scale": bound}


def main():
    rng = random.Random(SEED)
    cases = []
    while len(cases) < CASES:
        drawn = case(rng)
        if drawn is not None:
            cases.append(drawn)
    OUT.write_text(json.dumps({"cases": cases}, allow_nan=False) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}", file=sys.stderr)


if __name__ == "__main__":
    main()
