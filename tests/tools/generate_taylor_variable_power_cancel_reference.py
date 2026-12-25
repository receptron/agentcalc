# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference Taylor coefficients at 0 for tests/engine/test_taylorVariablePowerCancel.ts: f(x)^g(x) for polynomials f
and g whose base starts small but normal, where the double route EXP(g*LN(f)) rounds e^(g_0 ln f_0) and sums LN f's
coefficients, growing like (f_1/f_0)^k, that cancel to the answer. The exponent starts at 0, 1 or 2.

FIXED holds the issue's formulas and a coefficient close to the correction's cutoff; the rest are drawn from SEED, each coefficient a double of at most 15 significant
digits, so the formula's literals are exactly those doubles. Each series is worked in mpmath at PRECISION_DIGITS digits
as exp(g*ln f) by the truncated-series recurrences for ln and exp; a coefficient outside the normal doubles is written as
null (the test checks only the cases whose every coefficient is a normal double).

Writes tests/engine/fixtures/taylor-variable-power-cancel-reference.json.
Regenerate with:  uv run tests/tools/generate_taylor_variable_power_cancel_reference.py && yarn format
"""

import json
import random
from pathlib import Path

import mpmath

PRECISION_DIGITS = 800
mpmath.mp.dps = PRECISION_DIGITS
SEED = 20261225
DRAWN = 150
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "taylor-variable-power-cancel-reference.json"
SMALLEST_NORMAL = mpmath.mpf(2) ** -1022
LARGEST = mpmath.mpf(2) ** 1024
START_DECADES = [-300, -200, -100, -40, -10]
LATER_DECADES = [-1, 0, 1]
START_POWERS = [0, 1, 2]

FIXED = [
    ([1e-100, 1.0], [2.0, 1.0], 3),
    ([1e-100, 1.0], [1.0, -200.0], 3),
    ([5.1193634140970e-100, 7.15215273874218], [1.0, -214.023590103174], 3),
    # A plain coefficient just past the cutoff near the subnormal grid, where the cutoff times the coefficient rounds up.
    ([1.0, 4.05108737057e-152], [1.0, 5.7746620644928e-157], 2),
]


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


def fifteen_digits(value):
    return float(f"{value:.14e}")


def drawn(rng):
    length = rng.randint(2, 6)
    later = lambda: fifteen_digits(rng.choice([-1, 1]) * rng.uniform(0.5, 1.5) * 10 ** rng.choice(LATER_DECADES))
    base = [fifteen_digits(rng.uniform(0.5, 1.5) * 10 ** rng.choice(START_DECADES))] + [later() for _ in range(length - 1)]
    exponent = [float(rng.choice(START_POWERS))] + [later() for _ in range(length - 1)]
    return base, exponent, length - 1


def term(value, power):
    literal = repr(value).upper()
    return literal if power == 0 else f"{literal}*x" if power == 1 else f"{literal}*x^{power}"


def polynomial(coefficients):
    return "+".join(f"({term(value, k)})" for k, value in enumerate(coefficients))


def normal_or_null(value):
    return float(value) if SMALLEST_NORMAL <= abs(value) < LARGEST else (0.0 if value == 0 else None)


def padded(coefficients, order):
    return [mpmath.mpf(c) for c in coefficients] + [mpmath.mpf(0)] * (order + 1 - len(coefficients))


def case(base, exponent, order):
    series = exp_series(product(padded(exponent, order), ln_series(padded(base, order))))
    formula = f"=TAYLOR(LAMBDA(x,({polynomial(base)})^({polynomial(exponent)})),0,{order})"
    return {"formula": formula, "base": base, "exponent": exponent, "coefficients": [normal_or_null(c) for c in series]}


def main():
    rng = random.Random(SEED)
    cases = [case(*fixed) for fixed in FIXED] + [case(*drawn(rng)) for _ in range(DRAWN)]
    OUT.write_text(json.dumps({"seed": SEED, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
