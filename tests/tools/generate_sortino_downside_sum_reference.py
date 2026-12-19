# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""SORTINO where a plain sum of squared shortfalls drops small squares, or a rounded quotient leaves the double range
early (#333): pinned in tests/engine/test_sortinoDownsideSum.ts.

Run: uv run -q --with mpmath python3 tests/tools/generate_sortino_downside_sum_reference.py

Inputs are exact binary doubles; the excess r - target is rounded to a double as the engine's subtraction does.
EXACT values take the exact mean. ENGINE values take the engine's mean by #328's rule (a finite plain left-to-right
mean, including zero, where the plain mean square is finite and nonzero; otherwise the exact sum over n; the computed
excesses must be finite) and are the double nearest mean * sqrt(periods * n / sum of squares). MEAN_SQUARES are exact Fractions rounded once. Roots and ratios are
mpmath at 400 bits, rounded once to a double.
"""

from fractions import Fraction
from functools import reduce
import math
import operator

import mpmath

mpmath.mp.prec = 400


def series(gain, large, small, count):
    return [gain, large] + [small] * count


def excess(returns, target):
    return [float(Fraction(r) - Fraction(target)) for r in returns]


def exact_mean(values):
    return sum((Fraction(v) for v in values), Fraction(0)) / len(values)


def engine_mean(values):
    # Python's built-in sum compensates, so the engine's plain sum is reduced in order instead.
    plain = values[0] if all(v == values[0] for v in values) else reduce(operator.add, values, 0.0) / len(values)
    square = reduce(operator.add, (min(v, 0.0) * min(v, 0.0) for v in values), 0.0) / len(values)
    usable = math.isfinite(plain) and square != 0 and math.isfinite(square)
    return Fraction(plain) if usable else exact_mean(values)


def mean_square(values):
    return sum((Fraction(min(v, 0.0)) ** 2 for v in values), Fraction(0)) / len(values)


def ratio(mean, values, periods):
    square = mean_square(values)
    root = mpmath.sqrt(mpmath.mpf(square.numerator) / square.denominator)
    return mpmath.mpf(mean.numerator) / mean.denominator / root * mpmath.sqrt(periods)


def number(value):
    return repr(float(value))


# (label, returns, target, periods)
PINNED = [
    ("issue", series(1.0, -(2.0**-7), -(2.0**-34), 16381), 0.0, 1.0),
    ("quarter units", series(0.5, -0.25, -(2.0**-30), 5000), 0.0, 12.0),
    ("one large loss", series(3.0, -1.0, -(2.0**-27), 3000), 0.0, 252.0),
    ("target above zero", series(1.0, -0.5, 2.0**-10 - 2.0**-40, 4000), 2.0**-10, 1.0),
] + [(f"generated {k}", series(1.0 + k / 8, -(2.0 ** -(k + 1)), -(2.0 ** -(k + 30)), 1000 + 997 * k), 0.0, 1.0) for k in range(8)]

print("EXACT")
for label, returns, target, periods in PINNED:
    values = excess(returns, target)
    print(f'  ["{label}", {number(ratio(exact_mean(values), values, periods))}],')

CODEX_SQUARES = [
    ("midpoint bit", [-1.0, -5 * 2.0**-28, -3 * 2.0**-28, -2 * 2.0**-28, -(2.0**-28), -(2.0**-28), -(2.0**-60), 0.0]),
    ("underflowing shifted square", [-1.0, -(2.0**-600), -(2.0**-27), -(2.0**-27)]),
    ("subnormal boundary", [v * 2.0**-511 for v in [-(1 - 2.0**-53), -(1 - 2.0**-53), -1.0]]),
    ("correction overflow", [-1.3407807929942596e154] + [-(2.0**485)] * 16381),
]

print("MEAN_SQUARES")
for label, values in CODEX_SQUARES:
    print(f'  ["{label}", {number(mean_square(values))}],')

GAIN = 8.988465674311588e307
ENGINE = [
    ("issue reversed", list(reversed(PINNED[0][1])), 1.0),
    ("quotient overflow, quarter periods", series(GAIN, -0.125, -1.5 * 2.0**-30, 14), 0.25),
    ("2^1023, quarter periods", series(2.0**1023, -0.125, -(2.0**-30), 14), 0.25),
    ("2^1023, 254 small losses, 4 periods", series(2.0**1023, -1 / 16, -(2.0**-31), 254), 4.0),
    ("2^1023, 4 periods", series(2.0**1023, -0.25, -(2.0**-29), 14), 4.0),
    ("Codex's second gain, 4 periods", series(GAIN, -0.25, -1.5 * 2.0**-29, 14), 4.0),
    ("non-square periods", [35.333306666666665, -4.0] + [-9.516232010235183e-8] * 10 + [0.0] * 4, 1.000000029802322),
    ("shifted shortfalls", [v * 2.0**600 for v in [-0.1, -0.1, -0.4]], 1.0),
    ("correction overflow", CODEX_SQUARES[3][1], 1.0),
    ("correction overflow reversed", list(reversed(CODEX_SQUARES[3][1])), 1.0),
    ("dropped gains, 4 periods", [2.0**1023, -0.25, -3 * 2.0**-30] + [2.0**969] * 13, 4.0),
    ("1E308 over 0.1, periods 0.01", [1e308, -0.1], 0.01),
    ("unannualised underflow, periods 2^1000", [-(2.0**500), 2.0**500, 2.0**-700], 2.0**1000),
    ("unannualised underflow, periods 2^300", [-(2.0**500), 2.0**500, 2.0**-700], 2.0**300),
] + [(f"mean square: {label}", values, 1.0) for label, values in CODEX_SQUARES[:3]]

print("ENGINE")
for label, values, periods in ENGINE:
    print(f'  ["{label}", {number(ratio(engine_mean(values), values, periods))}, {periods!r}],')

# The fully exact ratio's distance from the overflow threshold, in units of the largest double's last unit.
UNIT = mpmath.mpf(2) ** 971
THRESHOLD = mpmath.mpf(2) ** 1024 - mpmath.mpf(2) ** 970
print("DISTANCES")
for label, values, periods in ENGINE[1:6] + ENGINE[10:12]:
    print(f'  ["{label}", {number((ratio(exact_mean(values), values, periods) - THRESHOLD) / UNIT)}],')
