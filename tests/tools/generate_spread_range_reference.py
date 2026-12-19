# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.4.1"]
# ///
"""DEVSQ, VAR.S, VAR.P, STDEV.S and STDEV.P at both ends of the double range (#329).

Writes tests/engine/fixtures/spread-range-reference.json, which tests/engine/test_spreadRange.ts compares the
engine's spread functions against. Each input is the exact binary double; the mean and the sums of squares are exact
Fractions, each rounded once to a double (subnormals included); a root starts from mpmath at 400 bits and is then
settled exactly, against the squares of the midpoints between doubles. An answer past the largest double is null.
Regenerate with:  uv run -q tests/tools/generate_spread_range_reference.py && yarn prettier --write tests/engine/fixtures/spread-range-reference.json
"""

import json
import math
import random
import struct
from fractions import Fraction
from pathlib import Path

import mpmath

PRECISION_BITS = 400
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "spread-range-reference.json"
SEED = 329
LARGEST = 1.7976931348623157e308
SMALLEST = 5e-324


def up(value: float, steps: int) -> float:
    """The double `steps` units above `value`."""
    for _ in range(steps):
        value = math.nextafter(value, math.inf)
    return value


HAND_PICKED = [
    [1e308, 1.0000000000000002e308],
    [1.0, 1.0000000000000002],
    [1e-200, 2e-200],
    [1e308, up(1e308, 1), up(1e308, 3)],
    [1e-300, up(1e-300, 1)],
    [1e-300, up(1e-300, 1), up(1e-300, 2), up(1e-300, 5)],
    [2.2250738585072014e-308, 2.225073858507201e-308],
    [1.7e308, -1.7e308],
    [LARGEST, -LARGEST, LARGEST],
    [1.79e308, 1e308, -1.5e308],
    [1.7e308, 1.7e308, 1.6e308],
    [LARGEST, math.nextafter(LARGEST, 0)],
    [-1e-200, 2e-200, -3e-200, 5e-201],
    [1.0, -1.0, 1e-300],
    [1e308, -1e308, 1.5e308, -1.7e308],
    [SMALLEST, 2 * SMALLEST],
    [SMALLEST, 2 * SMALLEST, 3 * SMALLEST, 4 * SMALLEST],
    [4e-320, -3e-321, 1e-322],
    [1e308, 1e-308],
    [1e154, up(1e154, 1)],
    [1e-160, 3e-160],
    [1e-160, 2.5e-160, -1.3e-160, 4e-161],
    [3.3e-158, -1.1e-158, 7e-159],
    [1e153, -5e153, 1.9e154],
    [1e153, -1e153, 1.8e154],
]

# Where the engine's plain sum of squares S stops holding, for the pair ±a: S/n = a² against 2^-1022 below, S = 2a²
# against the largest double above.
HELD_EDGE = 2.0**-511
OVERFLOW_EDGE = 2.0**511.5
EDGE_FACTORS = [1 - 2.0**-20, 1 - 2.0**-52, 1.0, 1 + 2.0**-52, 1 + 2.0**-20]
EDGE_SHIFTS = [-2.0**-20, -(2.0**-52), 0.0, 2.0**-52, 2.0**-20]


def sparse_outlier(exponent: int) -> list[float]:
    """Many copies of 1.9 · 2^exponent, the first raised by 2^(exponent - 52): a mean that drifts by many gaps."""
    base = 1.9 * 2.0**exponent
    return [base + 2.0 ** (exponent - 52)] + [base] * 587


def tiny_tail(exponent: int, negative_first: bool) -> list[float]:
    """±1.4 · 2^exponent, pairs ±2^(exponent - 28), and ±2^(exponent - 500): a term too small for a compensated sum."""
    sign = -1.0 if negative_first else 1.0
    pairs = [term for _ in range(128) for term in (sign * 2.0 ** (exponent - 28), -sign * 2.0 ** (exponent - 28))]
    head = [sign * 1.4 * 2.0**exponent, -sign * 1.4 * 2.0**exponent]
    tail = [sign * 2.0 ** (exponent - 500), -sign * 2.0 ** (exponent - 500)]
    return head + pairs + tail


CANCELLING = [sparse_outlier(e) for e in (-700, 700)] + [
    values for e in (-520, 700) for negative_first in (False, True) for values in (tiny_tail(e, negative_first), tiny_tail(e, negative_first)[::-1])
]


def generated(rng: random.Random) -> list[list[float]]:
    """Random samples, n from 2 to 20, centred and near-equal, at exponents across the range; longer ones whose squared
    deviations are subnormal, each rounded on its own where the variance is summed directly; then pairs either side of
    the edges of the engine's plain sum."""
    samples = []
    for exponent in (-1070, -1000, -600, -300, -150, 0, 150, 300, 600, 1000, 1020):
        for _ in range(3):
            n = rng.randint(2, 20)
            scale = 2.0**exponent
            centre = rng.choice([0.0, rng.uniform(-1, 1) * scale * 2**10])
            values = [centre + rng.uniform(-1, 1) * scale for _ in range(n)]
            samples.append([v for v in values if math.isfinite(v)])
        base = rng.uniform(1, 1.7) * 2.0 ** min(exponent, 1023)
        samples.append([up(base, rng.randint(0, 6)) for _ in range(rng.randint(2, 12))])
    for _ in range(6):
        samples.append([rng.uniform(-1, 1) * 2.0**-535 for _ in range(rng.randint(20, 40))])
    for edge in (HELD_EDGE, OVERFLOW_EDGE):
        samples.extend([edge * factor, -edge * factor] for factor in EDGE_FACTORS)
    samples.extend([0.0, 2.0 * HELD_EDGE * (1 + shift)] for shift in EDGE_SHIFTS)
    return [sample for sample in samples if len(sample) >= 2] + near_equal(rng)


def near_equal(rng: random.Random) -> list[list[float]]:
    """Many copies of one double and a few of its next ones, in any order, at both ends of the range: the plain mean
    of such a sample drifts by many gaps."""
    samples = []
    for base in (1e308, 1.7e308, 2.0**1000 * 1.3, 1e-200, 2.0**-900 * 1.7, 2.0**-1000 * 1.1, 1e-310):
        for _ in range(4):
            n = rng.randint(2, 100)
            values = [up(base, rng.choice([0, 0, 0, 1, 2])) for _ in range(n)]
            samples.append(values if len(set(values)) > 1 else values[:-1] + [up(base, 1)])
    return samples


def rounded(value: Fraction) -> float | None:
    """`value` rounded once to a double, or None past the largest."""
    try:
        result = float(value)
    except OverflowError:
        return None
    return result if math.isfinite(result) else None


def even(a: float, b: float) -> float:
    """Of two neighbouring doubles, the one whose last bit is 0."""
    return a if struct.unpack("<q", struct.pack("<d", a))[0] % 2 == 0 else b


def settled(guess: float, value: Fraction) -> float | None:
    """The double nearest √value, ties to even, from a guess within a step: compare the squares of the midpoints.
    Past the largest double's upper midpoint, None."""
    below, above = math.nextafter(guess, 0), math.nextafter(guess, math.inf)
    upper_edge = Fraction(above) if math.isfinite(above) else Fraction(LARGEST) + Fraction(2) ** 971
    lower = ((Fraction(below) + Fraction(guess)) / 2) ** 2 if guess > 0 else Fraction(-1)
    upper = ((Fraction(guess) + upper_edge) / 2) ** 2
    if lower > value:
        return settled(below, value)
    if upper < value:
        return settled(above, value) if math.isfinite(above) else None
    if lower == value:
        return even(below, guess)
    return even(guess, above) if upper == value else guess


def root(value: Fraction) -> float | None:
    """√value rounded once: mpmath's 400-bit root as a guess, settled exactly. A midpoint whose square is the value
    rounds to the even double."""
    exact = mpmath.sqrt(mpmath.mpf(value.numerator) / value.denominator)
    mantissa, exponent = exact.man_exp if exact != 0 else (0, 0)
    guess = rounded(Fraction(mantissa) * Fraction(2) ** exponent)
    return None if guess is None else settled(guess, value)


def case(values: list[float]) -> dict:
    exact = [Fraction(v) for v in values]
    n = len(exact)
    centre = sum(exact, Fraction(0)) / n
    squares = sum(((v - centre) ** 2 for v in exact), Fraction(0))
    return {
        "values": values,
        "devsq": rounded(squares),
        "varS": rounded(squares / (n - 1)),
        "varP": rounded(squares / n),
        "stdevS": root(squares / (n - 1)),
        "stdevP": root(squares / n),
    }


def main() -> None:
    mpmath.mp.prec = PRECISION_BITS
    samples = HAND_PICKED + CANCELLING + generated(random.Random(SEED))
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": [case(sample) for sample in samples]}, indent=2) + "\n")
    print(f"wrote {FIXTURE}")


if __name__ == "__main__":
    main()
