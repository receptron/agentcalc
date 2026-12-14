# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "sympy==1.14.0"]
# ///
"""Reference answers for POLYDIV, POLYGCD, POLYFACTOR and APART, from sympy 1.14.0's div, gcd,
factor_list and apart over the rationals.

Writes tests/engine/fixtures/polynomial-algebra-reference.json, which tests/engine/test_polynomialAlgebra.ts
compares the engine against. Coefficients run lowest degree first. Inputs are built from seeded random
factors so that common factors, repeated factors and irreducible quadratics occur; a coefficient is a whole
number or a fraction with a small denominator that RATIONAL recovers from its double, and is written as that
double. Exact answers are written as "n/d" text. numpy 2.5.5's polydiv is checked against each exact
division on the way.

POLYFACTOR's factors are listed by degree, then by coefficients from the constant term; APART's terms are
the polynomial part first, then each factor in that order with its powers rising.
Regenerate with:  uv run tests/tools/generate_polynomial_algebra_reference.py  (then `yarn format`).
"""

import json
import random
from fractions import Fraction
from pathlib import Path

import numpy as np
import sympy

SEED = 1746
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "polynomial-algebra-reference.json"
CASES = 60
MAX_READ_DENOMINATOR = 10**6
NUMPY_AGREEMENT = 1e-6
X = sympy.Symbol("x")


def text(q):
    q = sympy.Rational(q)
    return f"{q.p}/{q.q}"


def coefficients(poly):
    """A sympy expression's coefficients, lowest degree first; [] for 0."""
    p = sympy.Poly(poly, X, domain="QQ")
    return [] if p.is_zero else list(reversed(p.all_coeffs()))


def expression(values):
    return sum(sympy.Rational(c) * X**k for k, c in enumerate(values))


def as_double(q):
    value = float(q)
    assert Fraction(value).limit_denominator(MAX_READ_DENOMINATOR) == Fraction(q.p, q.q), q
    return value


def random_coefficient(rng, rational):
    whole = rng.randint(-9, 9)
    return sympy.Rational(whole, rng.randint(1, 12)) if rational else sympy.Integer(whole)


def random_polynomial(rng, degree, rational=False):
    values = [random_coefficient(rng, rational) for _ in range(degree)] + [sympy.Integer(rng.choice([-3, -2, -1, 1, 2, 3]))]
    return expression(values)


def irreducible_quadratic(rng):
    a, b = rng.randint(-4, 4), rng.randint(1, 6)
    return (X - a) ** 2 + b


def random_factor(rng):
    kind = rng.random()
    if kind < 0.55:
        return rng.choice([1, 2, 3]) * X - rng.randint(-5, 5)
    if kind < 0.85:
        return irreducible_quadratic(rng)
    return random_polynomial(rng, rng.randint(3, 4))


def product_of_factors(rng, count, max_power=3):
    return sympy.expand(sympy.Mul(*[random_factor(rng) ** rng.randint(1, max_power) for _ in range(count)]))


def doubles(poly):
    return [as_double(c) for c in coefficients(poly)]


def matches_numpy(numpy_values, exact):
    """numpy's coefficients equal the exact ones: their count once numpy's rounding-sized top terms are
    trimmed, then each to NUMPY_AGREEMENT (np.allclose alone would broadcast a single coefficient)."""
    trimmed = list(numpy_values)
    while len(trimmed) > 1 and abs(trimmed[-1]) <= NUMPY_AGREEMENT:
        trimmed.pop()
    return len(trimmed) == len(exact) and np.allclose(trimmed, exact, rtol=0, atol=NUMPY_AGREEMENT)


def div_case(rng, rational):
    a = random_polynomial(rng, rng.randint(0, 8), rational)
    b = random_polynomial(rng, rng.randint(0, 5), rational)
    quotient, remainder = sympy.div(a, b, X, domain="QQ")
    a_values, b_values = doubles(a), doubles(b)
    q_numpy, r_numpy = np.polynomial.polynomial.polydiv(a_values, b_values)
    q_exact = [float(c) for c in coefficients(quotient)] or [0.0]
    assert matches_numpy(q_numpy, q_exact), (a, b)
    r_exact = [float(c) for c in coefficients(remainder)] or [0.0]
    assert matches_numpy(r_numpy, r_exact), (a, b)
    return {"a": a_values, "b": b_values, "quotient": [text(c) for c in coefficients(quotient)], "remainder": [text(c) for c in coefficients(remainder)]}


def gcd_case(rng):
    common = product_of_factors(rng, rng.randint(0, 2), 2)
    a = sympy.expand(common * product_of_factors(rng, rng.randint(1, 2), 2) * rng.choice([1, 2, -3, sympy.Rational(1, 2)]))
    b = sympy.expand(common * product_of_factors(rng, rng.randint(1, 2), 2) * rng.choice([1, -1, 5, sympy.Rational(2, 3)]))
    return {"a": doubles(a), "b": doubles(b), "gcd": [text(c) for c in coefficients(sympy.gcd(a, b))]}


def factor_order(pair):
    values = [int(c) for c in coefficients(pair[0])]
    return (len(values), values, pair[1])


def factor_case(poly):
    content, factors = sympy.factor_list(poly, X)
    listed = sorted(((f, m) for f, m in factors), key=factor_order)
    return {
        "coefficients": doubles(poly),
        "content": text(content),
        "factors": [{"factor": [text(c) for c in coefficients(f)], "multiplicity": int(m)} for f, m in listed],
    }


def term_of(expr):
    """One apart term as (numerator, base, power): the base primitive with a positive leading coefficient, 1 for a polynomial term."""
    numerator, denominator = sympy.fraction(sympy.together(expr))
    content, factors = sympy.factor_list(denominator, X)
    assert len(factors) <= 1, expr
    base, power = factors[0] if factors else (sympy.Integer(1), 1)
    return (sympy.expand(numerator / content), base, power)


def apart_order(term):
    numerator, base, power = term
    values = [int(c) for c in coefficients(base)]
    return (len(values), values, power)


def apart_case(numerator, denominator):
    grouped = {}
    for t in sympy.Add.make_args(sympy.apart(numerator / denominator, X)):
        top, base, power = term_of(t)
        key = (sympy.expand(base), power)
        grouped[key] = sympy.expand(grouped.get(key, 0) + top)
    listed = sorted(((top, base, power) for (base, power), top in grouped.items() if top != 0), key=apart_order)
    return {
        "numerator": doubles(numerator),
        "denominator": doubles(denominator),
        "terms": [{"numerator": [text(c) for c in coefficients(n)], "base": [text(c) for c in coefficients(b)], "power": int(p)} for n, b, p in listed],
    }


def named_factor_cases():
    named = [
        X**3 - 6 * X**2 + 11 * X - 6,
        X**4 + 1,
        X**4 - 10 * X**2 + 1,
        X**6 - 1,
        X**12 - 1,
        X**15 - 1,
        X**24 - 1,
        X**30 - 1,
        sympy.expand((2 * X + 3) ** 3 * (X**2 - 2)),
        sympy.expand(6 * (X**2 + 1) ** 2 * (3 * X - 1)),
        sympy.expand(sympy.Rational(1, 2) * X**2 - sympy.Rational(1, 8)),
        X**8 - 40 * X**6 + 352 * X**4 - 960 * X**2 + 576,
        sympy.expand((X**4 + X + 1) * (X**5 - X + 1) * (X**3 + 7)),
        sympy.Integer(-7),
        X,
        X**5,
    ]
    return [factor_case(poly) for poly in named]


def main():
    rng = random.Random(SEED)
    cases = {
        "div": [div_case(rng, k % 3 == 2) for k in range(CASES)],
        "gcd": [gcd_case(rng) for _ in range(CASES)],
        "factor": named_factor_cases() + [factor_case(sympy.expand(rng.choice([1, -1, 2, -6, 12]) * product_of_factors(rng, rng.randint(1, 4)))) for _ in range(CASES)],
        "apart": [
            apart_case(sympy.Integer(1), X**3 - X),
            apart_case(X**4 + 1, X**3 - X),
            apart_case(3 * X + 1, X**4 + 3 * X**2 + 2),
            apart_case(sympy.Integer(1), (X**2 + 1) ** 2),
            *[apart_case(random_polynomial(rng, rng.randint(0, 6)), product_of_factors(rng, rng.randint(1, 3), 2)) for _ in range(CASES)],
        ],
    }
    OUT.write_text(json.dumps({"source": "sympy 1.14.0", "seed": SEED, "cases": cases}, indent=1) + "\n")
    print(f"wrote {sum(len(v) for v in cases.values())} cases to {OUT}")


if __name__ == "__main__":
    main()
