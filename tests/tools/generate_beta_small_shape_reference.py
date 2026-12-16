# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for I_x(a, b) past the turning point with a small second shape, where the answer stays small and
1 − (the upper part) cancels.

Writes tests/engine/fixtures/beta-small-shape-reference.json, which tests/engine/test_betaSmallShapePastTurn.ts compares
regularizedBetaFromLogs against. Each case takes 1 − x as a fraction of the turning point's, (b + 1) / (a + b + 2), so x
sits past it. The answers are 1 − I_(1−x)(b, a) at 80 digits, I_(1−x)(b, a) by its power series, whose terms are all
positive, at exactly the doubles the test passes.
Regenerate with:  uv run tests/tools/generate_beta_small_shape_reference.py
"""

import json
from pathlib import Path

import mpmath

DIGITS = 80
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "beta-small-shape-reference.json"
FIRST_SHAPES = [0.01, 1.0, 13.759665499225763, 10798.0, 1e8, 7.116025499586256e14]
SECOND_SHAPES = [1e-9, 1e-6, 0.000021, 1e-3, 0.2]
# 1 − x as a fraction of the turning point's.
FRACTIONS = [0.1, 0.5, 0.99]
HALF = 0.5


def upper_series(y, p, q):
    """I_y(p, q) = y^p (1 − y)^q / (p B(p, q)) · Σ (p + q)ₙ / (p + 1)ₙ · yⁿ."""
    log_beta = mpmath.loggamma(p) + mpmath.loggamma(q) - mpmath.loggamma(p + q)
    front = mpmath.exp(p * mpmath.log(y) + q * mpmath.log1p(-y) - log_beta) / p
    cutoff = mpmath.mpf(10) ** -(DIGITS + 10)
    term, total, n = mpmath.mpf(1), mpmath.mpf(1), 0
    while term > total * cutoff or n < (p + q) * y:
        term *= (p + q + n) / (p + 1 + n) * y
        total += term
        n += 1
    return front * total


def case(a: float, b: float, fraction: float) -> dict:
    complement = min(fraction * (b + 1) / (a + b + 2), HALF)
    log_complement = float(mpmath.log(mpmath.mpf(complement)))
    log_x = float(mpmath.log1p(-mpmath.mpf(complement)))
    y = 1 - mpmath.exp(mpmath.mpf(log_x))
    expected = 1 - upper_series(y, mpmath.mpf(b), mpmath.mpf(a))
    return {"logX": log_x, "logComplement": log_complement, "a": a, "b": b, "expected": float(expected)}


def main() -> None:
    mpmath.mp.dps = DIGITS
    cases = [case(a, b, fraction) for a in FIRST_SHAPES for b in SECOND_SHAPES for fraction in FRACTIONS]
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
