# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference coefficients of a^r for tests/engine/test_taylorPowerOverflow.ts and test_taylorTinyExponent.ts: a
truncated series of doubles raised to a constant power, worked in mpmath at PRECISION_BITS bits from the doubles given,
as exp(r * ln(a)) by the truncated-series identities for ln and exp, a route that shares nothing with the engine's
power recurrence; and ACOSH and ASINH of a series, as ln(u + (u^2 -+ 1)^(1/2)).

Prints each case's coefficients as repr(float(...)), so the literals round-trip.
Run with:  uv run tests/tools/generate_taylor_power_reference.py
"""

import math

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


def power_series(a, r):
    """A negative start only to a whole power: (-a)^r times (-1)^r."""
    sign = -1 if a[0] < 0 else 1
    exponent = [mpmath.mpf(r) * term for term in ln_series([mpmath.mpf(sign * x) for x in a])]
    return [sign**int(r) * c if sign < 0 else c for c in exp_series(exponent)]


def times(a, b):
    return [mpmath.fsum(a[j] * b[k - j] for j in range(k + 1)) for k in range(len(a))]


def inverse_hyperbolic(u, sign):
    u = [mpmath.mpf(x) for x in u]
    radicand = times(u, u)
    radicand[0] += sign
    root = exp_series([mpmath.mpf(0.5) * term for term in ln_series(radicand)])
    return ln_series([x + y for x, y in zip(u, root)])


def nearest_double(c):
    """Below the normal numbers, c in whole steps of 2^-1074 first: float() rounds to 53 bits before it scales."""
    if abs(c) >= mpmath.ldexp(1, -1022):
        return float(c)
    return math.copysign(float(mpmath.nint(mpmath.ldexp(abs(c), 1074))) * 2.0**-1074, -1 if c < 0 else 1)


def show(label, coefficients):
    print(label, "[" + ", ".join(repr(nearest_double(c)) for c in coefficients) + "]")


POWERS = [
    # label, coefficients, exponent
    ("issue 257", [1e308, 1e308, 5.1e307], 0.001),
    ("issue 253", [1, 1, 0, 7 / 256, 1 / 8192], 1 + 2**-52),
    ("issue 253, comment", [5e307, 2.7e306, 1e308, 5e307], 1.0000000000287574e-5),
    ("(1+1E154x+1E-150x^2)^2", [1, 1e154, 1e-150, 0, 0, 0], 2),
    ("(1+1E154x+x^2)^2", [1, 1e154, 1, 0, 0], 2),
    ("SQRT(2^501*(1+5*2^258x+25*2^514x^2+x^3))", [2.0**501, 5 * 2.0**759, 25 * 2.0**1015, 2.0**501], 0.5),
    ("SQRT(2^500+2^630(1+2^-30)x+2^758(1+2^-29)x^2+2^780x^3)", [2.0**500, 2.0**630 * (1 + 2.0**-30), 2.0**758 * (1 + 2.0**-29), 2.0**780], 0.5),
    ("(1+1E20x+1E-20x^2+2E307x^5)^2", [1, 1e20, 1e-20, 0, 0, 2e307], 2),
    ("(3+0.1x+1E150x^2+x^3+1E308x^4)^1", [3, 0.1, 1e150, 1, 1e308], 1),
    ("[2^1023, 0, 1.4052341443621771e-169]^0.5", [2.0**1023, 0, 1.4052341443621771e-169], 0.5),
    ("[1e308, 0, 1e308, 1e-200]^0.5", [1e308, 0, 1e308, 1e-200], 0.5),
    ("(1E-150+1E-150x+1E308x^2+1E308x^3)^2", [1e-150, 1e-150, 1e308, 1e308], 2),
    ("(1E-150+1.2345E-20x^2+1E308x^3)^2", [1e-150, 0, 1.2345e-20, 1e308], 2),
    ("[1, 1, 1e-320, 0.3, 0.7, 0.2]^0.5", [1, 1, 1e-320, 0.3, 0.7, 0.2], 0.5),
    ("[2^-700, 2^-710, 1.0625*2^-722, 2^-737]^0.5", [2.0**-700, 2.0**-710, 1.0625 * 2.0**-722, 2.0**-737], 0.5),
    ("[1e-200, 0, 0, 1e-100, 0, 0, 0, 1e-124, 1e-124]^(1+2^-52)", [1e-200, 0, 0, 1e-100, 0, 0, 0, 1e-124, 1e-124], 1 + 2.0**-52),
    ("[1, 0, 0, 1, 0, 1, 0, 0.875049009, 1.875]^0.000049009", [1, 0, 0, 1, 0, 1, 0, 0.875049009, 1.875], 0.000049009),
    ("[1, 0, 0, 1, 3.09, 0, 0, 0, -4.75, 0]^(2+2^-51)", [1, 0, 0, 1, 3.09, 0, 0, 0, -4.75, 0], 2 + 2.0**-51),
    ("[1, 0, 0, 1, 0, 3.13, 0, 0, 0, 0, -4.869]^(2+2^-51)", [1, 0, 0, 1, 0, 3.13, 0, 0, 0, 0, -4.869], 2 + 2.0**-51),
    ("[1, 1, 0 x7, 2.9, -17.330399999999997]^(7+2^-50)", [1, 1, 0, 0, 0, 0, 0, 0, 0, 2.9, -17.330399999999997], 7 + 2.0**-50),
    ("[2^100, 2^-880, 2^100]^(3*2^-54)", [2.0**100, 2.0**-880, 2.0**100], 3 * 2.0**-54),
    ("nearLargest^0.1", [5.272054970264435e300, 4.164882980287075e142, 5.632128238677979e189, 1.3358519077301025e301], 0.1),
    (
        "pastLoss^(1/3)",
        [9.991564750671387e306, 5.770556449890136e274, 1.4349780082702637e307, 5.659777641296386e27, -2.625744819641113e121, -2.1699326038360596e61, -2.65010404586792e271],
        1 / 3,
    ),
    (
        "judgedPast^(1/3)",
        [7.960500717163085e306, 1.2229557037353515e180, 1.1148853302001954e-103, 1.220108985900879e307, -2.968843460083008e105, -11115.93723297119],
        1 / 3,
    ),
    ("(1+2^-40 + 1E-300x + 1E300x^2)^2000", [1 + 2.0**-40, 1e-300, 1e300], 2000),
    ("[largest double, 1, 0]^0.5", [1.7976931348623157e308, 1, 0], 0.5),
    ("[largest double, 1, 0]^-0.5", [1.7976931348623157e308, 1, 0], -0.5),
    ("[largest double, 1, 0]^0.25", [1.7976931348623157e308, 1, 0], 0.25),
    ("[2, 1, 1]^2^-600", [2, 1, 1], 2.0**-600),
    ("[2, 1+3*2^-52]^(1.5*2^-600)", [2, 1 + 3 * 2.0**-52], 1.5 * 2.0**-600),
    ("[1-2^-53, 1e300]^1e18", [1 - 2.0**-53, 1e300], 1e18),
    ("[1+2^-52, 1e300]^-1e18", [1 + 2.0**-52, 1e300], -1e18),
    ("[-1, 1]^-1025", [-1, 1], -1025),
    ("[9, 9*2^-1074]^0.5", [9, 9 * 2.0**-1074], 0.5),
    ("issue 503: [1e308, 0, 5e307]^-1", [1e308, 0, 5e307], -1),
    ("[1e308, 0, 5e307, 0, 1e308]^-1", [1e308, 0, 5e307, 0, 1e308], -1),
    ("[1e308, 5e307, 1e308, 1e307]^-1", [1e308, 5e307, 1e308, 1e307], -1),
    ("[1e308, 0, 5e307]^-1.0000001", [1e308, 0, 5e307], -1.0000001),
    ("[-1e308, 0, 5e307]^-1", [-1e308, 0, 5e307], -1),
    ("[1e300, 0, 1e300]^-1.03", [1e300, 0, 1e300], -1.03),
]
FUNCTIONS = [
    ("ACOSH(1E154+1E153x+5E151x^2)", [1e154, 1e153, 5e151, 0, 0, 0], -1),
    ("ASINH(1E154+1E153x+5E151x^2)", [1e154, 1e153, 5e151, 0, 0, 0], 1),
]

if __name__ == "__main__":
    for label, a, r in POWERS:
        show(label, power_series(a, r))
    for label, u, sign in FUNCTIONS:
        show(label, inverse_hyperbolic(u, sign))
