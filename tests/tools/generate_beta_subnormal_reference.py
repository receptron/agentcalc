# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for the incomplete beta I_x(a, b) where it is a subnormal double, in units of the smallest.

Writes tests/engine/fixtures/beta-subnormal-reference.json, which tests/engine/test_betaSubnormal.ts compares
regularizedBetaFromLogs against. Each case picks ln x as the double that puts the answer near a chosen multiple of
the smallest double, then takes the answer by mpmath's betainc at exactly that ln x; its multiple is exact, so the
test can say which side of a rounding boundary the engine must land on.
Regenerate with:  uv run tests/tools/generate_beta_subnormal_reference.py
"""

import json
from pathlib import Path

import mpmath

PRECISION_BITS = 400
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "beta-subnormal-reference.json"
SMALLEST = mpmath.mpf(2) ** -1074
# Multiples of the smallest double: either side of a half (0 or the smallest), of 1½ (1 or 2 units), and far above.
RATIOS = [0.3, 0.45, 0.55, 0.7, 1.4, 1.6, 2.6, 7.3, 1e3, 1e9]
SMALL_FIRST_SHAPES = [0.5, 0.25, 0.9, 0.05]
LARGE_FIRST_SHAPES = [1.0, 2.0]
SECOND_SHAPES = [0.5, 3.0, 200.0]


def log_x_for(ratio: float, a: float, b: float) -> float:
    """ln x whose leading term x^a / (a·B(a, b)) is ratio times the smallest double."""
    log_beta = mpmath.log(mpmath.beta(a, b))
    return float((mpmath.log(ratio * SMALLEST) + mpmath.log(a) + log_beta) / a)


def case(ratio: float, a: float, b: float) -> dict:
    log_x = log_x_for(ratio, a, b)
    x = mpmath.exp(mpmath.mpf(log_x))
    exact = mpmath.betainc(a, b, 0, x, regularized=True)
    return {
        "logX": log_x,
        "logComplement": float(mpmath.log1p(-x)),
        "a": a,
        "b": b,
        "ratio": float(exact / SMALLEST),
    }


def main() -> None:
    mpmath.mp.prec = PRECISION_BITS
    cases = [case(ratio, a, b) for a in SMALL_FIRST_SHAPES for b in SECOND_SHAPES for ratio in RATIOS]
    cases += [case(ratio, a, b) for a in LARGE_FIRST_SHAPES for b in SECOND_SHAPES for ratio in RATIOS]
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
