# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference Taylor coefficients for tests/engine/test_taylorPowerUnderflow.ts and test_taylorPowerOverflow.ts: a constant power a(x)^r of a series whose
start's power a_0^r is below the normal doubles, though later coefficients need not be.

Each series is worked in mpmath at PRECISION_DIGITS digits from the doubles the formula's literals round to, by the
truncated-series recurrence p_k = (1/(k a_0)) Σ_{j=1}^{k} ((r+1) j − k) a_j p_{k−j}. Prints each case's coefficients
rounded once to their nearest double (on the subnormal grid below the normal numbers), as repr, so the literals
round-trip.
Run with:  uv run tests/tools/generate_taylor_power_underflow_reference.py
"""

import mpmath

from generate_taylor_power_reference import nearest_double

PRECISION_DIGITS = 60
mpmath.mp.dps = PRECISION_DIGITS


def power_series(a, r):
    p = [a[0] ** r]
    for k in range(1, len(a)):
        p.append(mpmath.fsum(((r + 1) * j - k) * a[j] * p[k - j] for j in range(1, k + 1)) / (k * a[0]))
    return p


def padded(coefficients, order):
    return [mpmath.mpf(c) for c in coefficients] + [mpmath.mpf(0)] * (order + 1 - len(coefficients))


# (label, the base's coefficients at the point, r, scale, offset, order): offset + scale × base^r.
CASES = [
    ("x^2 at 1E-200", [1e-200, 1.0], 2, 1.0, 0.0, 2),
    ("1+1.5E308*x^2 at 1E-200", [1e-200, 1.0], 2, 1.5e308, 1.0, 2),
    ("x^2.5 at 1E-200", [1e-200, 1.0], 2.5, 1.0, 0.0, 3),
    ("(0.5+1E300*x)^1100 at 0", [0.5, 1e300], 1100, 1.0, 0.0, 2),
    ("(1E-170+x)^3 at 0", [1e-170, 1.0], 3, 1.0, 0.0, 3),
    ("x^-2 at 1E200", [1e200, 1.0], -2, 1.0, 0.0, 2),
    ("(1E290+1.7E308*x)^-1.12 at 0", [1e290, 1.7e308], -1.12, 1.0, 0.0, 1),
    ("(4.13722994627155E-142-7.82733916584157E-109*x+4.78383472955613E-73*x^2)^2.25 at 0", [4.13722994627155e-142, -7.82733916584157e-109, 4.78383472955613e-73], 2.25, 1.0, 0.0, 2),
    ("(1E308+5E307*x^2)^-1.0000001 at 0", [1e308, 0.0, 5e307], -1.0000001, 1.0, 0.0, 2),
    ("(4.469444793151709E-247+6665190414856574*x+1E-300*x^2)^1.25 at 0", [4.469444793151709e-247, 6665190414856574.0, 1e-300], 1.25, 1.0, 0.0, 2),
    ("(0.75+x)^2500 at 0", [0.75, 1.0], 2500, 1.0, 0.0, 2),
    ("(1.04E-104+1E5*x)^3.0004000000000004 at 0", [1.04e-104, 1e5], 3.0004000000000004, 1.0, 0.0, 4),
    ("(1.04E-104+1E5*x+1E-200*x^5)^3.0004000000000004 at 0", [1.04e-104, 1e5, 0.0, 0.0, 0.0, 1e-200], 3.0004000000000004, 1.0, 0.0, 5),
    ("(1.2908905299846084E-142-1.017459482420236E100*x^2-6.383859042543917E-51*x^3)^2.25 at 0", [1.2908905299846084e-142, 0.0, -1.017459482420236e100, -6.383859042543917e-51], 2.25, 1.0, 0.0, 4),
]

if __name__ == "__main__":
    for label, a, r, scale, offset, order in CASES:
        power = [mpmath.mpf(scale) * c for c in power_series(padded(a, order), mpmath.mpf(r))]
        power[0] += mpmath.mpf(offset)
        print(label, order, [repr(nearest_double(c)) for c in power])
