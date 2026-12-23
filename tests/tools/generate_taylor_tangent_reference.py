# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference Taylor coefficients for tests/engine/test_taylorTangentOverflow.ts: TAN, COT, SEC and CSC of series whose
double recurrence passes the largest double though the coefficient does not.

Each series is worked in mpmath at PRECISION_DIGITS digits from the doubles its formula's literals round to: sine and
cosine by their truncated-series identity, then the quotient series. A different route from the engine's, which solves
the Riccati equation from a rounded start. Prints each case's coefficients as repr(float(...)).
Run with:  uv run tests/tools/generate_taylor_tangent_reference.py
"""

import mpmath

PRECISION_DIGITS = 120
mpmath.mp.dps = PRECISION_DIGITS


def sine_cosine(a):
    s = [mpmath.sin(a[0])]
    c = [mpmath.cos(a[0])]
    for k in range(1, len(a)):
        s.append(mpmath.fsum(j * a[j] * c[k - j] for j in range(1, k + 1)) / k)
        c.append(-mpmath.fsum(j * a[j] * s[k - j] for j in range(1, k + 1)) / k)
    return s, c


def quotient(top, bottom):
    q = []
    for k in range(len(top)):
        q.append((top[k] - mpmath.fsum(bottom[j] * q[k - j] for j in range(1, k + 1))) / bottom[0])
    return q


def series(coefficients, order):
    padded = [mpmath.mpf(value) for value in coefficients] + [0.0] * (order + 1)
    return [mpmath.mpf(value) for value in padded[: order + 1]]


def tangent_family(name, a):
    s, c = sine_cosine(a)
    one = [mpmath.mpf(1)] + [mpmath.mpf(0)] * (len(a) - 1)
    top, bottom = {"TAN": (s, c), "COT": (c, s), "SEC": (one, c), "CSC": (one, s)}[name]
    return quotient(top, bottom)


CASES = [
    ("TAN", "1E308*x^2", [0.0, 0.0, 1e308], 3),
    ("TAN", "1E308*x^2", [0.0, 0.0, 1e308], 2),
    ("COT", "1+1E308*x^2", [1.0, 0.0, 1e308], 3),
    ("SEC", "1E308*x^2", [0.0, 0.0, 1e308], 3),
    ("CSC", "1+1E308*x^2", [1.0, 0.0, 1e308], 3),
    ("SEC", "1E-100*x+1E308*x^2", [0.0, 1e-100, 1e308], 3),
    ("TAN", "-0.5-1E308*x^2+3*x^3", [-0.5, 0.0, -1e308, 3.0], 3),
    ("SEC", "2+1E200*x", [2.0, 1e200], 1),
    ("CSC", "-1-1.5E308*x^2", [-1.0, 0.0, -1.5e308], 2),
]

for name, argument, coefficients, order in CASES:
    answer = tangent_family(name, series(coefficients, order))
    print(f'["=TAYLOR(LAMBDA(x,{name}({argument})),0,{order})", [{", ".join(repr(float(v)) for v in answer)}]],')
