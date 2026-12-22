# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.4.1"]
# ///
"""The callers of the sample and population spreads at both ends of the double range (#339).

Writes tests/engine/fixtures/spread-callers-range-reference.json, which tests/engine/test_spreadCallersRange.ts
compares the engine against. Each input is the exact binary double. A ratio or a spread is written as the root of one
exact Fraction, rounded once (subnormals included); VAR.PARAM and CVAR's normal factor is mpmath's at 400 bits, the
answer rounded once from there. An answer past the largest double is null.
  VOLATILITY  sqrt(var_s · periods)               SHARPE   mean / sd_s · sqrt(periods)
  SEM         sqrt(var_s / n)                     VARIATION sd_p / mean
  CAPM.BETA   Σ(r − r̄)(b − b̄) / Σ(b − b̄)²        COHEN.D  (x̄ − ȳ) / pooled sd, or over sqrt((var_x + var_y) / 2) paired
  HEDGES.G    d · (1 − 3 / (4N − 9))
  VAR.PARAM   mean + sd_s · Φ⁻¹(α)                CVAR     mean − sd_s · φ(Φ⁻¹(α)) / α,  α = 1 − confidence
Regenerate with:  uv run -q tests/tools/generate_spread_callers_range_reference.py && yarn prettier --write tests/engine/fixtures/spread-callers-range-reference.json
"""

import itertools
import json
import math
import random
import struct
from fractions import Fraction
from pathlib import Path

import mpmath

PRECISION_BITS = 400
ROOT_BITS = 300
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "spread-callers-range-reference.json"
SEED = 339
SMALLEST_NORMAL = 2.0**-1022
SMALLEST = 5e-324
LARGEST = 1.7976931348623157e308
PERIODS = [1.0, 252.0, 1e300]
# In the far tail the engine's normal factor is a few units off at any scale; the range is what these cases test.
CONFIDENCES = [0.95, 0.99]
EXPONENTS = (-1072, -1060, -1000, -700, -540, -520, 500, 520, 700, 1000, 1020)


def rounded(value: Fraction) -> float | None:
    try:
        result = float(value)
    except OverflowError:
        return None
    return result if math.isfinite(result) else None


def root(value: Fraction) -> Fraction:
    """√value to ROOT_BITS bits past its own scale, a guess within a step of the rounded root."""
    if value == 0:
        return Fraction(0)
    shift = ROOT_BITS - (value.numerator.bit_length() - value.denominator.bit_length()) // 2
    scaled = (value.numerator << (2 * shift)) // value.denominator if shift >= 0 else value.numerator // (value.denominator << (-2 * shift))
    return Fraction(math.isqrt(scaled), 1 << shift) if shift >= 0 else Fraction(math.isqrt(scaled) << -shift)


def even(a: float, b: float) -> float:
    """Of two neighbouring doubles, the one whose last bit is 0."""
    return a if struct.unpack("<q", struct.pack("<d", a))[0] % 2 == 0 else b


def settled(guess: float, value: Fraction) -> float | None:
    """The double nearest √value, ties to even, from a guess within a step: compare the squares of the midpoints."""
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
    if upper == value:
        # The tie past the largest double rounds to infinity, as IEEE's overflow threshold does.
        return even(guess, above) if math.isfinite(above) else None
    return guess


def root_rounded(value: Fraction) -> float | None:
    """√value rounded once, ties to even, None past the largest double; the close root settled exactly."""
    if value == 0:
        return 0.0
    close = root(value)
    if close >= 2 * Fraction(LARGEST):
        return None
    guess = rounded(close)
    return settled(LARGEST if guess is None else guess, value)


def signed_root(sign: Fraction, square: Fraction) -> float | None:
    magnitude = root_rounded(square)
    return None if magnitude is None else -magnitude if sign < 0 else magnitude if sign > 0 else 0.0


def moments(values: list[float]) -> tuple[Fraction, Fraction, int]:
    exact = [Fraction(v) for v in values]
    mean = sum(exact, Fraction(0)) / len(exact)
    return mean, sum(((v - mean) ** 2 for v in exact), Fraction(0)), len(exact)


def single(values: list[float]) -> list[dict]:
    mean, squares, n = moments(values)
    if squares == 0:
        return []
    cases = [{"name": "SEM", "values": values, "expected": root_rounded(squares / (n - 1) / n)}]
    cases += [{"name": "VOLATILITY", "values": values, "periods": p, "expected": root_rounded(squares / (n - 1) * Fraction(p))} for p in PERIODS]
    cases += [{"name": "SHARPE", "values": values, "periods": p, "expected": signed_root(mean, mean * mean * Fraction(p) * (n - 1) / squares)} for p in PERIODS]
    if mean != 0:
        cases.append({"name": "VARIATION", "values": values, "expected": signed_root(mean, squares / n / (mean * mean))})
    cases += [normal_fit(values, mean, squares / (n - 1), confidence) for confidence in CONFIDENCES]
    return cases


def normal_fit(values: list[float], mean: Fraction, variance: Fraction, confidence: float) -> dict:
    alpha = 1 - mpmath.mpf(confidence)
    z = mpmath.sqrt(2) * mpmath.erfinv(2 * alpha - 1)
    spread = mpmath.sqrt(mpmath.mpf(variance.numerator) / variance.denominator)
    centre = mpmath.mpf(mean.numerator) / mean.denominator
    var_param = centre + spread * z
    cvar = centre - spread * mpmath.npdf(z) / alpha
    # The size of the terms the answer is the sum of: a double mean and spread are each a unit of it from exact.
    terms = (abs(centre) + abs(spread * z), abs(centre) + abs(spread * mpmath.npdf(z) / alpha))
    scale = {"varParamScale": capped(terms[0]), "cvarScale": capped(terms[1])}
    return {"name": "NORMAL.FIT", "values": values, "confidence": confidence, "varParam": as_double(var_param), "cvar": as_double(cvar), **scale}


def capped(value) -> float:
    """A terms' size past the largest double is held at it: the answer can be finite though its terms are not."""
    rounded_value = as_double(value)
    return LARGEST if rounded_value is None else min(rounded_value, LARGEST)


def as_double(value) -> float | None:
    """mpmath's value rounded once; man_exp carries the magnitude, the sign apart."""
    mantissa, exponent = abs(value).man_exp if value != 0 else (0, 0)
    return rounded((-1 if value < 0 else 1) * Fraction(mantissa) * Fraction(2) ** exponent)


def paired(first: list[float], second: list[float]) -> list[dict]:
    m1, s1, n1 = moments(first)
    m2, s2, n2 = moments(second)
    cases = []
    if s2 != 0 and n1 == n2:
        exact1, exact2 = [Fraction(v) for v in first], [Fraction(v) for v in second]
        cross = sum(((a - m1) * (b - m2) for a, b in zip(exact1, exact2)), Fraction(0))
        cases.append({"name": "CAPM.BETA", "values": first, "other": second, "expected": rounded(cross / s2)})
    if s1 + s2 != 0:
        difference = m1 - m2
        pooled = (s1 + s2) / (n1 + n2 - 2)
        d_square = difference * difference / pooled
        correction = 1 - Fraction(3, 4 * (n1 + n2) - 9)
        cases.append({"name": "COHEN.D", "values": first, "other": second, "paired": False, "expected": signed_root(difference, d_square)})
        cases.append({"name": "HEDGES.G", "values": first, "other": second, "paired": False, "expected": signed_root(difference, d_square * correction**2)})
    if s1 + s2 != 0 and n1 == n2:
        averaged = (s1 / (n1 - 1) + s2 / (n2 - 1)) / 2
        cases.append({"name": "COHEN.D", "values": first, "other": second, "paired": True, "expected": signed_root(m1 - m2, (m1 - m2) ** 2 / averaged)})
    return cases


def sample(rng: random.Random, exponent: int, n: int) -> list[float]:
    scale = 2.0**exponent
    centre = rng.choice([0.0, rng.uniform(-4, 4) * scale])
    values = [centre + rng.uniform(-1, 1) * scale for _ in range(n)]
    return [v if math.isfinite(v) else math.copysign(1.7e308, v) for v in values]


a = SMALLEST_NORMAL
HAND_PICKED_SINGLE = [[1e-200, 2e-200], [-a, SMALLEST, a], [SMALLEST, 4 * SMALLEST], [7.25 * a, 8.25 * a, 9.25 * a], [1e-150, 3e-150]]
HAND_PICKED_PAIRS = [([0.0, 3e-162], [0.0, 3e-162]), ([1e308, 1.7e308], [0.0, 1.0]), ([0.0, 1e200], [0.0, 1.0]), ([0.0, 3.2e-162], [3.2e-162, 3.2e-162])]

# Where shifting to one scale, or rounding a mean, a variance or a product first, loses what the exact answer keeps.
b = 1.9 * 2.0**700
ADJACENT = [b + 2.0**648, b]
WIDE = [[-1e-100, 1e-100, SMALLEST], [-1e100, 1e100, 1e-250], ADJACENT, [-1.5e308, 1.5e308], [-1e-200, 1e-220, 1e-200], [0.0, 1.5e308]]
CANCELLING = [list(order) for order in itertools.permutations([-1e200, 1.0, 1e200])]
WIDE_PAIRS = [
    ([1e300, -1e300, 0.0, 1e-100], [0.0, 0.0, -1.25 * 2.0**-511, 1.25 * 2.0**-511]),
    ([1e300, -1e300, 0.0, 1e-100], [0.0, 0.0, -1e154, 1e154]),
    ([0.0, 1e-250], [0.0, 1e-100]),
    ([0.0, 1.5e154], [1.5e154, 3e154]),
    ([0.0, 1e-200], [1.0, 1.0]),
    (ADJACENT, [b, b]),
    ([-1e-100, 1e-100], [1e-310, 1e-310]),
    ([1.5e308, 1.7e308], [-1.5e308, -1.7e308]),
    # Unequal counts and spreads, where the pooled and the averaged variances differ.
    ([0.0, 1e-200], [0.0, 0.0, 0.0]),
    ([0.0, 1e-200, 4e-200], [3e-200, 1e-201]),
]


def check_overflow_tie() -> None:
    """The square of the overflow threshold rounds to infinity, as IEEE's tie does; just below it, to the largest double."""
    tie = (Fraction(LARGEST) + Fraction(2) ** 970) ** 2
    assert root_rounded(tie - 1) == LARGEST
    assert root_rounded(tie) is None
    assert root_rounded(tie + 1) is None


def main() -> None:
    check_overflow_tie()
    mpmath.mp.prec = PRECISION_BITS
    rng = random.Random(SEED)
    singles = HAND_PICKED_SINGLE + WIDE + CANCELLING + [sample(rng, e, rng.randint(2, 9)) for e in EXPONENTS for _ in range(3)]
    pairs = HAND_PICKED_PAIRS + WIDE_PAIRS
    for e in EXPONENTS:
        n = rng.randint(2, 9)
        pairs.append((sample(rng, e, n), sample(rng, e, n)))
        pairs.append((sample(rng, e, n), sample(rng, rng.choice(EXPONENTS), n)))
    cases = [case for values in singles for case in single(values)] + [case for first, second in pairs for case in paired(first, second)]
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases}, indent=2) + "\n")
    print(f"wrote {FIXTURE}: {len(cases)} cases")


if __name__ == "__main__":
    main()
