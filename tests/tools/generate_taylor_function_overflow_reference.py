# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference Taylor coefficients for tests/engine/test_taylorFunctionOverflow.ts: SIN, COS, SINH and COSH of series
whose double recurrence passes the largest double though the coefficient does not.

Each series is worked in mpmath at PRECISION_DIGITS digits from the doubles its formula's literals round to, by the
truncated-series identity for sin and cos together. Prints each case's coefficients as repr(float(...)), so the
literals round-trip.
Run with:  uv run tests/tools/generate_taylor_function_overflow_reference.py
"""

import mpmath

PRECISION_DIGITS = 120
mpmath.mp.dps = PRECISION_DIGITS


def sine_cosine(a, hyperbolic):
    sign = 1 if hyperbolic else -1
    s = [mpmath.sinh(a[0]) if hyperbolic else mpmath.sin(a[0])]
    c = [mpmath.cosh(a[0]) if hyperbolic else mpmath.cos(a[0])]
    for k in range(1, len(a)):
        s.append(mpmath.fsum(j * a[j] * c[k - j] for j in range(1, k + 1)) / k)
        c.append(sign * mpmath.fsum(j * a[j] * s[k - j] for j in range(1, k + 1)) / k)
    return s, c


def series(coefficients, order):
    padded = [mpmath.mpf(value) for value in coefficients] + [0.0] * (order + 1)
    return [mpmath.mpf(value) for value in padded[: order + 1]]


def forward(name, a):
    s, c = sine_cosine(a, name in ("SINH", "COSH"))
    return s if name in ("SIN", "SINH") else c


CASES = [
    ("SIN", "1E308*x^2", [0.0, 0.0, 1e308], 4),
    ("SIN", "1+1E308*x^2", [1.0, 0.0, 1e308], 2),
    ("COS", "1E308*x^2", [0.0, 0.0, 1e308], 3),
    ("SINH", "1E308*x^2", [0.0, 0.0, 1e308], 2),
    ("COSH", "0.5+1E308*x^2", [0.5, 0.0, 1e308], 2),
    ("COS", "1+1E308*x^2", [1.0, 0.0, 1e308], 2),
    ("SINH", "1.2E-8+1.7E308*x^2", [1.2e-8, 0.0, 1.7e308], 2),
]

for name, argument, coefficients, order in CASES:
    a = series(coefficients, order)
    answer = forward(name, a)
    print(f'["=TAYLOR(LAMBDA(x,{name}({argument})),0,{order})", [{", ".join(repr(float(v)) for v in answer)}]],')
