# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for I_x(a, b) with x near 1 and a large, where the continued fraction's coefficients cancel.

Writes tests/engine/fixtures/beta-near-one-reference.json, which tests/engine/test_betaNearOne.ts compares
regularizedBetaFromLogs against. Each case takes 1 − x = k / a, so x sits below the turning point (k well above b + 1),
where the continued fraction is used: past the power series' reach (k above 8), and within it, where the series serves
only the upper side. Each is also taken mirrored,
I_(1−x)(b, a) = 1 − I_x(a, b), which reaches the same fraction from the upper side. The answers are mpmath's
betainc at exactly the doubles the test passes.
Regenerate with:  uv run tests/tools/generate_beta_near_one_reference.py
"""

import json
from pathlib import Path

import mpmath

PRECISION_BITS = 400
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "beta-near-one-reference.json"
FIRST_SHAPES = [1e5, 1e8, 1e10, 1e13, 2e16]
SECOND_SHAPES = [1e-300, 0.5, 3.0]
# 1 − x as a multiple of 1 / a: at least three times the turning point's, b + 1, so a double x stays below it.
SPANS = [12.0, 30.0, 300.0]
# Within the power series' reach, (a + b)(1 − x) up to 8, for the second shapes whose turning point stays three-fold below.
SERIES_REACH_SPANS = [4.5, 7.5]
TURNING_POINT_MARGIN = 3.0


def case(a: float, b: float, span: float) -> list[dict]:
    complement = span / a
    log_x = float(mpmath.log1p(-mpmath.mpf(complement)))
    log_complement = float(mpmath.log(mpmath.mpf(complement)))
    x = mpmath.exp(mpmath.mpf(log_x))
    lower = mpmath.betainc(a, b, 0, x, regularized=True)
    upper = mpmath.betainc(b, a, 0, 1 - x, regularized=True)
    return [
        {"logX": log_x, "logComplement": log_complement, "a": a, "b": b, "expected": float(lower)},
        {"logX": log_complement, "logComplement": log_x, "a": b, "b": a, "expected": float(upper)},
    ]


def main() -> None:
    mpmath.mp.prec = PRECISION_BITS
    cases = [entry for a in FIRST_SHAPES for b in SECOND_SHAPES for span in SPANS for entry in case(a, b, span)]
    within_reach = [(b, span) for b in SECOND_SHAPES for span in SERIES_REACH_SPANS if span >= TURNING_POINT_MARGIN * (b + 1)]
    cases += [entry for a in FIRST_SHAPES for b, span in within_reach for entry in case(a, b, span)]
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
