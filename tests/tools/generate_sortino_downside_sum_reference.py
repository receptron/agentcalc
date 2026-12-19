# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""SORTINO over one large shortfall beside many small ones, whose squares a plain sum drops (#333): pinned in
tests/engine/test_sortinoDownsideSum.ts.

Run: uv run -q --with mpmath python3 tests/tools/generate_sortino_downside_sum_reference.py

Each series is [gain, large, small x count], built from exact binary doubles; the excess r - target is taken exactly
and rounded to a double as the engine's subtraction does. The mean and the sum of squares are exact Fractions, the
root and the ratio mpmath at 400 bits, rounded once to a double.
"""

from fractions import Fraction

import mpmath

mpmath.mp.prec = 400

# (label, gain, large shortfall, small shortfall, count, target, periods per year)
CASES = [
    ("issue", 1.0, -(2.0**-7), -(2.0**-34), 16381, 0.0, 1.0),
    ("quarter units", 0.5, -0.25, -(2.0**-30), 5000, 0.0, 12.0),
    ("one large loss", 3.0, -1.0, -(2.0**-27), 3000, 0.0, 252.0),
    ("target above zero", 1.0, -0.5, 2.0**-10 - 2.0**-40, 4000, 2.0**-10, 1.0),
]

GENERATED = 8


def generated(k):
    return (f"generated {k}", 1.0 + k / 8, -(2.0 ** -(k + 1)), -(2.0 ** -(k + 30)), 1000 + 997 * k, 0.0, 1.0)


def excess(returns, target):
    return [Fraction(float(Fraction(r) - Fraction(target))) for r in returns]


def sortino(values, periods):
    centre = sum(values, Fraction(0)) / len(values)
    downside = sum((min(v, Fraction(0)) ** 2 for v in values), Fraction(0)) / len(values)
    root = mpmath.sqrt(mpmath.mpf(downside.numerator) / downside.denominator)
    return mpmath.mpf(centre.numerator) / centre.denominator / root * mpmath.sqrt(periods)


for label, gain, large, small, count, target, periods in CASES + [generated(k) for k in range(GENERATED)]:
    values = excess([gain, large] + [small] * count, target)
    print(f'["{label}", {repr(float(sortino(values, periods)))}],')

# Near the largest double, finite or #NUM! follows the rounding of the denominator: each case's exact ratio, as its
# distance from the overflow threshold (the largest double plus half its last unit) in units of that last unit.
UNIT = Fraction(2) ** 971
THRESHOLD = Fraction(2) ** 1024 - Fraction(2) ** 970
NEAR_OVERFLOW = [
    ("finite, #NUM! before", 2.0**1023, 2.0**-29),
    ("#NUM!, finite before", 8.988465674311588e307, 1.5 * 2.0**-29),
]
for label, gain, small in NEAR_OVERFLOW:
    ratio = sortino([Fraction(gain), Fraction(-0.25)] + [Fraction(-small)] * 14, 4.0)
    distance = (ratio - mpmath.mpf(THRESHOLD.numerator)) / mpmath.mpf(UNIT.numerator)
    print(f'["{label}", {repr(float(distance))}],')

# One shortfall at -√MAX beside many at -2^485: the plain sum of squares stays finite, its correction would not.
# -1.3407807929942596e154 is the double nearest √MAX.
CORRECTION_OVERFLOW = [-1.3407807929942596e154] + [-(2.0**485)] * 16381
values = [Fraction(v) for v in CORRECTION_OVERFLOW]
square = sum((v**2 for v in values), Fraction(0)) / len(values)
print(f'["correction overflow mean square", {repr(float(square))}],')
print(f'["correction overflow", {repr(float(sortino(values, 1.0)))}],')
