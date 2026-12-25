# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference Taylor coefficients at 0 for tests/engine/test_taylorVariablePowerOverflow.ts: f(x)^g(x) for polynomials
f and g whose double route, EXP(g*LN(f)), passes the largest double though the coefficient does not, or starts below the
normal doubles though a later coefficient need not.

Each series is worked in mpmath at PRECISION_DIGITS digits, enough for terms near 1E616 cancelling to 1E308, from the
doubles the formula's literals round to, as exp(g*ln f) by the truncated-series recurrences for ln and exp. Prints each
case's coefficients as repr(float(...)), so the literals round-trip; a coefficient past the largest double prints inf.
UNDERFLOW_CASES print a value below the normal doubles rounded once on the subnormal grid, since float() of an mpf would
round it to 53 bits first and then onto the grid.
Run with:  uv run tests/tools/generate_taylor_variable_power_reference.py
"""

import math

import mpmath

PRECISION_DIGITS = 800
mpmath.mp.dps = PRECISION_DIGITS
SMALLEST_NORMAL = mpmath.mpf(2) ** -1022
GRID_STEPS = mpmath.mpf(2) ** 1074


def ln_series(f):
    log = [mpmath.log(f[0])]
    for k in range(1, len(f)):
        log.append((f[k] - mpmath.fsum(j * log[j] * f[k - j] for j in range(1, k)) / k) / f[0])
    return log


def product(a, b):
    return [mpmath.fsum(a[j] * b[k - j] for j in range(k + 1)) for k in range(len(a))]


def exp_series(a):
    e = [mpmath.exp(a[0])]
    for k in range(1, len(a)):
        e.append(mpmath.fsum(j * a[j] * e[k - j] for j in range(1, k + 1)) / k)
    return e


def padded(coefficients, order):
    return [mpmath.mpf(c) for c in coefficients] + [mpmath.mpf(0)] * (order + 1 - len(coefficients))


def nearest_double(c):
    if abs(c) >= SMALLEST_NORMAL:
        return float(c)
    return math.ldexp(float(int(mpmath.nint(c * GRID_STEPS))), -1074)


def power_series(f, g, order):
    return exp_series(product(padded(g, order), ln_series(padded(f, order))))


# (label, f's coefficients, g's coefficients, order): the literals as the formula writes them.
CASES = [
    ("(0.25+x)^(1+1.5E308*x)", [0.25, 1.0], [1.0, 1.5e308], 1),
    ("(0.1+1E308*x)^(1+x)", [0.1, 1e308], [1.0, 1.0], 1),
    ("(1+1E308*x)^(1+x)", [1.0, 1e308], [1.0, 1.0], 2),
    ("(0.25+x)^(1+1.5E308*x^2)", [0.25, 1.0], [1.0, 0.0, 1.5e308], 2),
    ("(0.25+x)^(2+1.5E308*x)", [0.25, 1.0], [2.0, 1.5e308], 1),
    ("(0.5+x)^(1.5E308*x)", [0.5, 1.0], [0.0, 1.5e308], 1),
    ("(0.25+x)^(1+1.5E308*x)", [0.25, 1.0], [1.0, 1.5e308], 2),
    ("(0.5+1E155*x)^(1+1E-5*x)", [0.5, 1e155], [1.0, 1e-5], 3),
    ("(0.1+x+1E307*x^2)^(2+8.68588963806504*x)", [0.1, 1.0, 1e307], [2.0, 8.68588963806504], 2),
]

# Series the plain double route cancels on, checked against the factored route directly.
DIRECT_CASES = [
    (
        "ordinary series, base slope 27 times its start",
        [0.5422217180021107, 14.814670854248106, 0.10475591449066997, -11.69324538204819, -1.3037130131851882, 14.369552826974541],
        [1.0, 0.0006270366723183543, -0.0009696622611954809, -0.0005043962204363198, 0.13602897932287306, -1.4465410839766264],
        5,
    ),
]

# Powers whose start f_0^g_0 lies below the normal doubles.
UNDERFLOW_CASES = [
    ("(1E-200+x)^(2+x)", [1e-200, 1.0], [2.0, 1.0], 1),
    ("(1E-200+x)^(2+x)", [1e-200, 1.0], [2.0, 1.0], 3),
    ("(1E-160+x)^(2+x)", [1e-160, 1.0], [2.0, 1.0], 1),
    ("(1E-160+x)^(2+x)", [1e-160, 1.0], [2.0, 1.0], 2),
    ("(1E-310+x)^(1+x)", [1e-310, 1.0], [1.0, 1.0], 2),
    ("(1E-170-1E138*x)^(2+4E305*x)", [1e-170, -1e138], [2.0, 4e305], 1),
    ("(3E-155+2E-160*x)^(2+0.5*x)", [3e-155, 2e-160], [2.0, 0.5], 2),
    ("(1E-200+x)^(2.5+x)", [1e-200, 1.0], [2.5, 1.0], 1),
    ("(1E-200+x)^(3+x)", [1e-200, 1.0], [3.0, 1.0], 2),
    ("(1E-120+x)^(3.25-x)", [1e-120, 1.0], [3.25, -1.0], 4),
    ("(1E200+x)^(-2+1E200*x)", [1e200, 1.0], [-2.0, 1e200], 1),
    ("(1E200+x)^(-2.5+1E200*x)", [1e200, 1.0], [-2.5, 1e200], 1),
]

if __name__ == "__main__":
    for label, f, g, order in CASES:
        power = exp_series(product(padded(g, order), ln_series(padded(f, order))))
        print(label, order, [repr(float(c)) for c in power])
    for label, f, g, order in DIRECT_CASES:
        power = exp_series(product(padded(g, order), ln_series(padded(f, order))))
        print(label, order, [repr(float(c)) for c in power])
    for label, f, g, order in UNDERFLOW_CASES:
        print(label, order, [repr(nearest_double(c)) for c in power_series(f, g, order)])
