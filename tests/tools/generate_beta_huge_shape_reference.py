# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for I_x(a, b) with the second shape b near the largest double, where the continued fraction's
coefficient products overflow and its even coefficients fall below the smallest double.

Writes tests/engine/fixtures/beta-huge-shape-reference.json, which tests/engine/test_betaHugeSecondShape.ts compares
regularizedBetaFromLogs against. Each case takes x = k / b, so b x = k is moderate and the answer is neither 0 nor 1;
with k below a + 1 it lies below the turning point, above it past it. Mirrored cases, with the huge shape first and
x rounding to 1, are left out; when this was written the side was chosen there from the rounded x (#288, since fixed).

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


def main() -> None:
    mpmath.mp.dps = DIGITS
    cases = [case(a, b, span) for a in FIRST_SHAPES for b in SECOND_SHAPES for span in SPANS]
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
