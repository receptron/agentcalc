# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference Taylor coefficients at 0 for tests/engine/test_taylorExpUnderflow.ts and test_taylorRangeKept.ts: EXP of a series, and a variable power
worked as exp(g*ln f), whose start e^(a_0) falls below the normal doubles though later coefficients need not.

Each series is worked in mpmath at PRECISION_DIGITS digits from the doubles the formula's literals round to, by the
truncated-series recurrences for ln and exp. Prints each case's coefficients as repr(float(...)), so the literals
round-trip; a value below the normal doubles can be a step of the subnormal grid off its nearest double there, which the
test allows.
Run with:  uv run tests/tools/generate_taylor_exp_underflow_reference.py
"""

import mpmath

PRECISION_DIGITS = 60
mpmath.mp.dps = PRECISION_DIGITS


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


# (label, the exponent's coefficients, order): EXP of that polynomial.
EXP_CASES = [
    ("EXP(-750+1E308*x)", [-750.0, 1e308], 1),
    ("EXP(-710+1E308*x^2)", [-710.0, 0.0, 1e308], 2),
    ("EXP(-745+700*x)", [-745.0, 700.0], 3),
    ("EXP(-720+x)", [-720.0, 1.0], 3),
    ("EXP(-800+1E300*x+1E300*x^2)", [-800.0, 1e300, 1e300], 2),
    ("EXP(-800+x)", [-800.0, 1.0], 2),
    ("EXP(-1454+1E308*x^2)", [-1454.0, 0.0, 1e308], 4),
]

# (label, f's coefficients, g's coefficients, order): f^g as exp(g*ln f).
POWER_CASES = [
    ("(1E-200+x)^(2+x)", [1e-200, 1.0], [2.0, 1.0], 1),
]

if __name__ == "__main__":
    for label, a, order in EXP_CASES:
        print(label, order, [repr(float(c)) for c in exp_series(padded(a, order))])
    for label, f, g, order in POWER_CASES:
        power = exp_series(product(padded(g, order), ln_series(padded(f, order))))
        print(label, order, [repr(float(c)) for c in power])
