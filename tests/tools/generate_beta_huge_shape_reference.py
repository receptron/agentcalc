# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for I_x(a, b) with the second shape b near the largest double, where the continued fraction's
coefficient products overflow and its even coefficients fall below the smallest double.

Writes tests/engine/fixtures/beta-huge-shape-reference.json, which tests/engine/test_betaHugeSecondShape.ts compares
regularizedBetaFromLogs against. Each case takes x = k / b, so b x = k is moderate and the answer is neither 0 nor 1;
with k below a + 1 it lies below the turning point, above it past it. Mirrored cases put the huge shape first, with
1 − x = k / a, where x itself often rounds to 1 and the side has to be read from 1 − x; they are answered as
1 − I_(1−x)(b, a) by the same series.

mpmath's betainc is not used: at these shapes its ln B, a difference of ln Γ near 1e311, keeps no digits at the
working precision. The answer is the positive series x^a (1 − x)^b / (a B(a, b)) · Σ (a + b)_n / (a + 1)_n xⁿ, with
ln B taken at enough digits for that difference, at exactly the doubles the test passes.
Regenerate with:  uv run tests/tools/generate_beta_huge_shape_reference.py
"""

import json
from pathlib import Path

import mpmath

DIGITS = 60
# ln Γ near the largest double is about 1e311, so its differences need that many digits more.
LOG_GAMMA_DIGITS = 400
SERIES_CUTOFF = mpmath.mpf(10) ** -70
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "beta-huge-shape-reference.json"
FIRST_SHAPES = [0.5, 1.0, 3.0, 7.5]
SECOND_SHAPES = [1e152, 1e200, 1e300, 1e308, 1.7976931348623157e308]
SPANS = [2.0, 5.0, 10.0, 40.0]
# Huge first shapes for the mirrored cases, down to where 1 − x = k / a is about an ulp of 1.
MIRRORED_FIRST_SHAPES = [1e17, 1e20, 1e100, *SECOND_SHAPES]
# Past the power series' reach, (a + b)(1 − x) above 8; within it 1 − the series cancels for small answers.
MIRRORED_SPANS = [10.0, 40.0]


def regularized_beta(x, a, b):
    with mpmath.workdps(LOG_GAMMA_DIGITS):
        log_beta = mpmath.loggamma(a) + mpmath.loggamma(b) - mpmath.loggamma(a + b)
    log_front = a * mpmath.log(x) + b * mpmath.log1p(-x) - log_beta
    term = mpmath.mpf(1)
    total = mpmath.mpf(1)
    n = 0
    while term > total * SERIES_CUTOFF or n < (a + b) * x:
        term *= (a + b + n) / (a + 1 + n) * x
        total += term
        n += 1
    return mpmath.exp(log_front) / a * total


def case(a: float, b: float, span: float) -> dict:
    x_double = span / b
    log_x = float(mpmath.log(mpmath.mpf(x_double)))
    log_complement = float(mpmath.log1p(-mpmath.mpf(x_double)))
    lower = regularized_beta(mpmath.exp(mpmath.mpf(log_x)), mpmath.mpf(a), mpmath.mpf(b))
    return {"logX": log_x, "logComplement": log_complement, "a": a, "b": b, "expected": float(lower)}


def mirrored_case(a: float, b: float, span: float) -> dict:
    complement_double = span / a
    log_x = float(mpmath.log1p(-mpmath.mpf(complement_double)))
    log_complement = float(mpmath.log(mpmath.mpf(complement_double)))
    upper = regularized_beta(mpmath.exp(mpmath.mpf(log_complement)), mpmath.mpf(b), mpmath.mpf(a))
    return {"logX": log_x, "logComplement": log_complement, "a": a, "b": b, "expected": float(1 - upper)}


def main() -> None:
    mpmath.mp.dps = DIGITS
    cases = [case(a, b, span) for a in FIRST_SHAPES for b in SECOND_SHAPES for span in SPANS]
    cases += [mirrored_case(a, b, span) for a in MIRRORED_FIRST_SHAPES for b in FIRST_SHAPES for span in MIRRORED_SPANS]
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
