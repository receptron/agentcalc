# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference Taylor coefficients at 0 for tests/engine/test_taylorExpUnderflow.ts and test_taylorRangeKept.ts: EXP of a
series whose start e^(a_0) falls below the normal doubles though later coefficients need not.

Each series is worked in mpmath at PRECISION_DIGITS digits from the doubles the formula's literals round to, by the
truncated-series recurrence for exp. Prints each case's coefficients as the nearest double, so the literals round-trip:
a value below the normal doubles is rounded once on the subnormal grid, since float() of an mpf would round it to 53 bits
first and then onto the grid. Each case also prints its subnormal coefficients in units of the grid's step, with the
distance to the nearest half step, so a case near a tie shows itself.
Run with:  uv run tests/tools/generate_taylor_exp_underflow_reference.py
"""

import math

import mpmath

PRECISION_DIGITS = 80
mpmath.mp.dps = PRECISION_DIGITS
SMALLEST_NORMAL = mpmath.mpf(2) ** -1022
GRID_STEPS = mpmath.mpf(2) ** 1074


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


def grid_units(c):
    steps = c * GRID_STEPS
    return mpmath.nstr(steps, 25), mpmath.nstr(abs(steps - mpmath.floor(steps) - mpmath.mpf(1) / 2), 3)


# (label, the exponent's coefficients, order): EXP of that polynomial.
EXP_CASES = [
    ("EXP(-750+1E308*x)", [-750.0, 1e308], 1),
    ("EXP(-710+1E308*x^2)", [-710.0, 0.0, 1e308], 2),
    ("EXP(-745+700*x)", [-745.0, 700.0], 3),
    ("EXP(-720+x)", [-720.0, 1.0], 3),
    ("EXP(-800+1E300*x+1E300*x^2)", [-800.0, 1e300, 1e300], 2),
    ("EXP(-800+x)", [-800.0, 1.0], 2),
    ("EXP(-1454+1E308*x^2)", [-1454.0, 0.0, 1e308], 4),
    ("EXP(-745+4.37636648509868*x)", [-745.0, 4.37636648509868], 1),
]

if __name__ == "__main__":
    for label, a, order in EXP_CASES:
        series = exp_series(padded(a, order))
        print(label, order, [repr(nearest_double(c)) for c in series])
        print("  subnormal, in grid steps (value, distance to a half step):", [grid_units(c) for c in series if abs(c) < SMALLEST_NORMAL])
