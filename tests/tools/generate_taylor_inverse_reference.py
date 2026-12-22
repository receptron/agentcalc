# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference coefficients of the inverse functions of a series for tests/engine/test_taylorInverseOverflow.ts, worked
in mpmath at PRECISION_BITS bits from the doubles given, through logarithms rather than the engine's integral of
a'*g(a): ASINH and ACOSH as ln(u + (u^2 +- 1)^(1/2)), ATANH as (ln(1 + u) - ln(1 - u))/2, ATAN as the imaginary part
of ln(1 + i*u), ASIN as that of ln((1 - u^2)^(1/2) + i*u), and ACOS as pi/2 - ASIN.

Prints each case's coefficients as repr(float(...)), so the literals round-trip.
Run with:  uv run tests/tools/generate_taylor_inverse_reference.py
"""

import mpmath

PRECISION_BITS = 8000
mpmath.mp.prec = PRECISION_BITS


def ln_series(a):
    out = [mpmath.log(a[0])]
    for k in range(1, len(a)):
        carried = mpmath.fsum(j * out[j] * a[k - j] for j in range(1, k))
        out.append((a[k] - carried / k) / a[0])
    return out


def exp_series(a):
    out = [mpmath.exp(a[0])]
    for k in range(1, len(a)):
        out.append(mpmath.fsum(j * a[j] * out[k - j] for j in range(1, k + 1)) / k)
    return out


def times(a, b):
    return [mpmath.fsum(a[j] * b[k - j] for j in range(k + 1)) for k in range(len(a))]


def root(a):
    return exp_series([term / 2 for term in ln_series(a)])


def shifted(a, constant):
    return [a[0] + constant] + a[1:]


def asinh(u):
    return ln_series([x + y for x, y in zip(u, root(shifted(times(u, u), 1)))])


def acosh(u):
    return ln_series([x + y for x, y in zip(u, root(shifted(times(u, u), -1)))])


def atanh(u):
    return [(p - m) / 2 for p, m in zip(ln_series(shifted(u, 1)), ln_series(shifted([-x for x in u], 1)))]


def atan(u):
    return [mpmath.im(c) for c in ln_series(shifted([1j * x for x in u], 1))]


def asin(u):
    cosine = root(shifted([-x for x in times(u, u)], 1))
    return [mpmath.im(c) for c in ln_series([c + 1j * x for c, x in zip(cosine, u)])]


def acos(u):
    return [mpmath.pi / 2 - c if k == 0 else -c for k, c in enumerate(asin(u))]


FUNCTIONS = {"ASIN": asin, "ACOS": acos, "ATAN": atan, "ASINH": asinh, "ACOSH": acosh, "ATANH": atanh}

CASES = [
    # function, coefficients of the argument
    ("ASIN", [0, 0, 1e308, 0, 0]),
    ("ACOS", [0, 0, 1e308, 0, 0]),
    ("ATANH", [0, 0, 1e308, 0, 0]),
    ("ASINH", [1e308, 1e307, 0, 0]),
    ("ASINH", [1e200, 1e199, 0, 0, 0]),
    ("ACOSH", [2, 0, 1e308]),
    ("ATAN", [1e308, 1e308]),
    ("ATAN", [1e200, 1e305, 0, 0]),
    ("ATAN", [1e160, 1e159, 0, 0, 0]),
    ("ASINH", [75 * 2.0**520, 75 * 3 * 2.0**620, 75 * 9 * 2.0**720 / 2]),
    ("ATAN", [5 * 2.0**520, 5 * 3 * 2.0**620, 5 * 9 * 2.0**720]),
    ("ATANH", [0.9999999999, 0, 3.5953865671722714e298]),
    ("ATANH", [0.9999999999, 1e140, -4.99999958579818e289]),
    ("ATAN", [2, 1e110, 4e219]),
    ("ASIN", [0.5, 0, 1e308]),
    ("ACOS", [0.5, 0, 1e308]),
]


for name, u in CASES:
    coefficients = FUNCTIONS[name]([mpmath.mpf(x) for x in u])
    print(name, u, "[" + ", ".join(repr(float(c)) for c in coefficients) + "]")
