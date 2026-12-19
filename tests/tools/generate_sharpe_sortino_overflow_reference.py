# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""SHARPE and SORTINO where the excess returns' plain sum, their spread or their squared shortfalls leave the double
range though the ratio does not (#327): pinned in tests/engine/test_sharpeSortinoOverflow.ts.

Run: uv run -q --with mpmath python3 tests/tools/generate_sharpe_sortino_overflow_reference.py

Each input is the exact binary double; the excess r - level is taken exactly too, then rounded to a double as the
engine's subtraction does. The mean and the sums of squares are exact Fractions, the root and the ratio mpmath at
400 bits, rounded once to a double.
"""

from fractions import Fraction

import mpmath

mpmath.mp.prec = 400

# (function, returns, level, periods per year)
CASES = [
    ("SHARPE", [1e308, 1.7e308], 0.0, 1.0),
    ("SHARPE", [1e308, 1.7e308], 0.0, 12.0),
    ("SHARPE", [1.6e308, 1.5e308, 1.7e308], 1e307, 1.0),
    ("SHARPE", [1.79e308, -1e308], 0.0, 1.0),
    ("SHARPE", [-1.7e308, 1.7e308, 1.7e308], 0.0, 252.0),
    ("SORTINO", [-1e308, -1.7e308, 1.0], 0.0, 1.0),
    ("SORTINO", [1.0, -1e200, 2.0], 0.0, 1.0),
    ("SORTINO", [1.0, -1e-200, 2.0], 0.0, 1.0),
    ("SORTINO", [1.7e308, 1e308, -1.0], 0.0, 1.0),
    ("SORTINO", [1.0, 2.0, -5e-324], 0.0, 1.0),
    ("SORTINO", [3.0, -1e-170, -2e-170], 0.0, 12.0),
    ("SORTINO", [-5e-324, 0.0], 0.0, 1.0),
    ("SORTINO", [1e200, 1.0, -1e200, -0.5], 0.0, 1.0),
    ("SORTINO", [1e308, 1e308, -0.1], 0.0, 0.01),
    ("SHARPE", [1e308, 1e308, -1e308, -1e308, 1e-100], 0.0, 1e308),
    ("SORTINO", [1e308, 1e308, -1e308, -1e308, 1e-100], 0.0, 1e308),
    ("SORTINO", [8.778810012547002e127, -2.819417967180913e-181, 0.0], 0.0, 1.0),
    ("SORTINO", [1.0, -1e-200], 0.0, 1.0),
]

# One shortfall of -2^665 and many of -2^638: shifted, each small square lies below half the large one's last unit.
MANY_SMALL_SQUARES = 10_000
LARGE_SHORTFALL = -(2.0**665)
SMALL_SHORTFALL = -(2.0**638)


def excess(returns, level):
    return [Fraction(float(Fraction(r) - Fraction(level))) for r in returns]


def mean(values):
    return sum(values, Fraction(0)) / len(values)


def ratio(numerator, square, periods):
    return mpmath.mpf(numerator.numerator) / numerator.denominator / mpmath.sqrt(
        mpmath.mpf(square.numerator) / square.denominator
    ) * mpmath.sqrt(periods)


def sharpe(values, periods):
    centre = mean(values)
    variance = sum(((v - centre) ** 2 for v in values), Fraction(0)) / (len(values) - 1)
    return ratio(centre, variance, periods)


def sortino(values, periods):
    downside = sum((min(v, Fraction(0)) ** 2 for v in values), Fraction(0)) / len(values)
    return ratio(mean(values), downside, periods)


for name, returns, level, periods in CASES:
    values = excess(returns, level)
    answer = sharpe(values, periods) if name == "SHARPE" else sortino(values, periods)
    print(name, returns, level, periods, repr(float(answer)), mpmath.nstr(answer, 25))

squares = [LARGE_SHORTFALL] + [SMALL_SHORTFALL] * MANY_SMALL_SQUARES
print("SORTINO", "[-2^665] + 10000 x [-2^638]", 0.0, 1.0, repr(float(sortino(excess(squares, 0.0), 1.0))))
