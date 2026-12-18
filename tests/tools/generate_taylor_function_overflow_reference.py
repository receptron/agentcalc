# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference Taylor coefficients for tests/engine/test_taylorFunctionOverflow.ts: SIN, COS, SINH, COSH, TAN, ASIN, ACOS,
ATAN, ATANH and ASINH of series whose double recurrence passes the largest double though the coefficient does not.

Each series is worked in mpmath at PRECISION_DIGITS digits from the doubles its formula's literals round to, by the
truncated-series identities: sin and cos together, an inverse function as the integral of a'·g(a). Prints each case's
coefficients as repr(float(...)), so the literals round-trip.
Run with:  uv run tests/tools/generate_taylor_function_overflow_reference.py
"""

import mpmath

PRECISION_DIGITS = 120
mpmath.mp.dps = PRECISION_DIGITS


def mul(a, b):
    return [mpmath.fsum(a[j] * b[k - j] for j in range(k + 1)) for k in range(len(a))]


def div(a, b):
    q = []
    for k in range(len(a)):
        q.append((a[k] - mpmath.fsum(b[j] * q[k - j] for j in range(1, k + 1))) / b[0])
    return q


def power(a, r):
    p = [a[0] ** r]
    for k in range(1, len(a)):
        p.append(mpmath.fsum((r * j - (k - j)) * a[j] * p[k - j] for j in range(1, k + 1)) / (k * a[0]))
    return p


def sine_cosine(a, hyperbolic):
    sign = 1 if hyperbolic else -1
    s = [mpmath.sinh(a[0]) if hyperbolic else mpmath.sin(a[0])]
    c = [mpmath.cosh(a[0]) if hyperbolic else mpmath.cos(a[0])]
    for k in range(1, len(a)):
        s.append(mpmath.fsum(j * a[j] * c[k - j] for j in range(1, k + 1)) / k)
        c.append(sign * mpmath.fsum(j * a[j] * s[k - j] for j in range(1, k + 1)) / k)
    return s, c


def constant(value, length):
    return [mpmath.mpf(value)] + [mpmath.mpf(0)] * (length - 1)


def add(a, b):
    return [u + v for u, v in zip(a, b)]


def sub(a, b):
    return [u - v for u, v in zip(a, b)]


def integrated(start, a, factor):
    derivative = mul([(k + 1) * a[k + 1] for k in range(len(a) - 1)] + [mpmath.mpf(0)], factor)
    return [start] + [derivative[k - 1] / k for k in range(1, len(a))]


def series(coefficients, order):
    padded = [mpmath.mpf(value) for value in coefficients] + [0.0] * (order + 1)
    return [mpmath.mpf(value) for value in padded[: order + 1]]


def inverse(name, a):
    one = constant(1, len(a))
    square = mul(a, a)
    rules = {
        "ASIN": (mpmath.asin, lambda: power(sub(one, square), mpmath.mpf(-1) / 2)),
        "ACOS": (mpmath.acos, lambda: [-v for v in power(sub(one, square), mpmath.mpf(-1) / 2)]),
        "ATAN": (mpmath.atan, lambda: div(one, add(one, square))),
        "ATANH": (mpmath.atanh, lambda: div(one, sub(one, square))),
        "ASINH": (mpmath.asinh, lambda: power(add(square, one), mpmath.mpf(-1) / 2)),
    }
    start, factor = rules[name]
    return integrated(start(a[0]), a, factor())


def forward(name, a):
    if name == "TAN":
        s, c = sine_cosine(a, False)
        return div(s, c)
    s, c = sine_cosine(a, name in ("SINH", "COSH"))
    return s if name in ("SIN", "SINH") else c


CASES = [
    ("SIN", "1E308*x^2", [0.0, 0.0, 1e308], 4),
    ("SIN", "1+1E308*x^2", [1.0, 0.0, 1e308], 2),
    ("COS", "1E308*x^2", [0.0, 0.0, 1e308], 3),
    ("SINH", "1E308*x^2", [0.0, 0.0, 1e308], 2),
    ("COSH", "0.5+1E308*x^2", [0.5, 0.0, 1e308], 2),
    ("TAN", "1E308*x^2", [0.0, 0.0, 1e308], 2),
    ("ASIN", "1E308*x^2", [0.0, 0.0, 1e308], 2),
    ("ASIN", "0.5+1E308*x^2", [0.5, 0.0, 1e308], 2),
    ("ACOS", "1E308*x^2", [0.0, 0.0, 1e308], 2),
    ("ATANH", "0.1+1E308*x^2", [0.1, 0.0, 1e308], 2),
    ("ASINH", "1E308+1E307*x", [1e308, 1e307], 2),
    ("ATAN", "1E200+1E200*x", [1e200, 1e200], 2),
    ("ATAN", "1E308+1E308*x", [1e308, 1e308], 1),
]

for name, argument, coefficients, order in CASES:
    a = series(coefficients, order)
    answer = forward(name, a) if name in ("SIN", "COS", "SINH", "COSH", "TAN") else inverse(name, a)
    print(f'["=TAYLOR(LAMBDA(x,{name}({argument})),0,{order})", [{", ".join(repr(float(v)) for v in answer)}]],')
