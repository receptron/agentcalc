# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""DEVSQ, VAR.S, VAR.P, STDEV.S and STDEV.P at both ends of the double range (#329).

Writes tests/engine/fixtures/spread-range-reference.json, which tests/engine/test_spreadRange.ts compares the
engine's spread functions against. Each input is the exact binary double; the mean and the sums of squares are exact
Fractions and the roots mpmath at 400 bits, each rounded once to a double (subnormals included). An answer past the
largest double is null.
Regenerate with:  uv run -q --with mpmath python3 tests/tools/generate_spread_range_reference.py && yarn prettier --write tests/engine/fixtures/spread-range-reference.json
"""

import json
import math
import random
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
]


def generated(rng: random.Random) -> list[list[float]]:
    """Random samples, n from 2 to 20, centred and near-equal, at exponents across the range; then longer ones whose
    squared deviations are subnormal, each rounded on its own where the variance is summed directly."""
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
    return [sample for sample in samples if len(sample) >= 2]


def rounded(value: Fraction) -> float | None:
    """`value` rounded once to a double, or None past the largest."""
    try:
        result = float(value)
    except OverflowError:
        return None
    return result if math.isfinite(result) else None


def root(value: Fraction) -> float | None:
    """√value rounded once: mpmath's 400-bit root, taken back to an exact Fraction before the rounding."""
    exact = mpmath.sqrt(mpmath.mpf(value.numerator) / value.denominator)
    mantissa, exponent = exact.man_exp if exact != 0 else (0, 0)
    return rounded(Fraction(mantissa) * Fraction(2) ** exponent)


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
    samples = HAND_PICKED + generated(random.Random(SEED))
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": [case(sample) for sample in samples]}, indent=2) + "\n")
    print(f"wrote {FIXTURE}")


if __name__ == "__main__":
    main()
