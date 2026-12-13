# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Reference means and standard errors for exactMoments.ts, from Python's exact rationals.

Each double is read as a fractions.Fraction, so the mean is float(Σv / n), which Python rounds once to the
nearest double (ties to even, subnormal answers included), and the standard error of the mean is
√((nΣv² − (Σv)²) / (n²(n − 1))), taken to far more than a double's bits with math.isqrt and written as a
mantissa in [1, 2) and a binary exponent, so that an error below the smallest number is still compared.

Writes tests/engine/fixtures/exact-moments-reference.json, which tests/engine/test_exactMoments.ts reads.
Regenerate with:  uv run tests/tools/generate_exact_moments_reference.py
"""

import json
import math
import random
from fractions import Fraction
from pathlib import Path

SEED = 1725
RANDOM_SETS = 120
ROOT_BITS = 2400
TINY = 5e-324
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "exact-moments-reference.json"

SPECIAL = [
    [1, 2, 3, 4],
    [0.1, 0.2, 0.3],
    [0.1, 0.1, 0.1],
    [2.0**53 - 3, 2.0**53 - 1, 2.0**53 - 2],
    [2.0**52, 2.0**52 + 1],
    [1e16, -1e16, 3],
    [2.0**120, 2.0**60, 5, -(2.0**60), -(2.0**120)],
    [1e300, -1e300, 3e-100],
    [1e308, 1e308, -1e308, -1e308, 5e-100],
    [1e308, 1e308, -1e308, -1e308, 40 * TINY],
    [1e308, 1e308, -1e308, -1e308, 2.0**-1017 + 32 * TINY, -(2.0**-1017), 0, 0],
    [2.0**-1021 + 10 * TINY] * 4 + [2.0**-1021 + 14 * TINY],
    [-TINY, 0, 0, 0, TINY],
    [0, 2 * TINY],
    [1.5e308, 1.5e308, 1e308],
    [1e308, 1.7e308, 1.79e308],
    [-0.0, 0.0],
]


def random_set(rng: random.Random) -> list[float]:
    size = rng.randint(2, 30)
    kind = rng.choice(["unit", "wide", "near", "tiny"])
    if kind == "unit":
        return [rng.uniform(-1, 1) for _ in range(size)]
    if kind == "wide":
        return [rng.choice([-1, 1]) * 10.0 ** rng.uniform(-300, 300) for _ in range(size)]
    if kind == "near":
        base = 10.0 ** rng.randint(0, 17)
        return [base + rng.randint(-5, 5) for _ in range(size)]
    return [rng.randint(-50, 50) * TINY for _ in range(size)]


def mantissa_and_exponent(value: Fraction) -> tuple[float, int]:
    """value = mantissa × 2^exponent with mantissa in [1, 2), for a positive value."""
    exponent = value.numerator.bit_length() - value.denominator.bit_length()
    if value < Fraction(2) ** exponent:
        exponent -= 1
    return float(value / Fraction(2) ** exponent), exponent


def moments(values: list[float]) -> dict:
    exact = [Fraction(v) for v in values]
    n = len(exact)
    total = sum(exact)
    spread = (n * sum(v * v for v in exact) - total * total) / (n * n * (n - 1))
    case = {"values": [repr(v) for v in values], "mean": repr(float(total / n))}
    if spread == 0:
        case["error"] = None
        return case
    root = Fraction(math.isqrt(spread.numerator * 2 ** (2 * ROOT_BITS) // spread.denominator), 2**ROOT_BITS)
    mantissa, exponent = mantissa_and_exponent(root)
    case["error"] = {"mantissa": repr(mantissa), "exponent": exponent}
    return case


def main() -> None:
    rng = random.Random(SEED)
    sets = SPECIAL + [random_set(rng) for _ in range(RANDOM_SETS)]
    OUT.write_text(json.dumps([moments(values) for values in sets], indent=1) + "\n")
    print(f"wrote {len(sets)} cases to {OUT}")


if __name__ == "__main__":
    main()
