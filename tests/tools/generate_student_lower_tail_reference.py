# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for Student's t CDF P(T ≤ x) at a tiny ν, on both sides of x = 0.

For x > 0 the engine forms it as ½ + P(0 < T < x) rather than 1 − P(T > x), which rounded a second time and kept
only the tail's absolute digits; for x < 0 it is the upper tail P(T > |x|), unchanged. With q = ½·I_y(ν/2, ½),
y = ν / (ν + x²), by mpmath's betainc at 400 bits, the answer is q for x ≤ 0 and 1 − q for x > 0; Python's float of
an mpf rounds correctly.

Writes tests/engine/fixtures/student-lower-tail-reference.json, which tests/engine/test_studentLowerTail.ts compares
studentCdf, studentUpperTail and DIST against.
Regenerate with:  uv run tests/tools/generate_student_lower_tail_reference.py
"""

import json
import math
import random
from pathlib import Path

import mpmath

SEED = 165
PRECISION_BITS = 400
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "student-lower-tail-reference.json"
HALF = mpmath.mpf(1) / 2
# ν below the engine's bound for the mass, CENTRAL_MASS_DF_BELOW, spread evenly in their exponent.
FREEDOM_EXPONENTS = (-15, math.log10(1e-4))
# |x| from far below to far above 1: at a tiny ν the tail stays near ½ across the whole double range.
SMALL_X_EXPONENTS = (-20, 1)
WIDE_X_EXPONENTS = (-300, 300)
DRAWS = 120
# The issue's example, DIST("t", 1E129, {1E-13, 0, 1}, "cdf") and the SF at −1E129, first; then a central tail
# where the mass is a unit from the rounded value and 1 − tail was on it; then a ν above the bound, where the mass
# would be two units away and 1 − tail is kept.
EXAMPLES = [(1e129, 1e-13), (1e300, 0.000089), (1.2876902234042757e240, 0.0008977466995)]

mpmath.mp.prec = PRECISION_BITS
rng = random.Random(SEED)


def cdf(x, df):
    """P(T ≤ x) for the double x and ν."""
    x = mpmath.mpf(x)
    df = mpmath.mpf(df)
    upper = HALF * mpmath.betainc(df / 2, HALF, 0, df / (df + x * x), regularized=True)
    return 1 - upper if x > 0 else upper


def drawn_case():
    df = 10 ** rng.uniform(*FREEDOM_EXPONENTS)
    size = 10 ** rng.uniform(*(SMALL_X_EXPONENTS if rng.random() < HALF else WIDE_X_EXPONENTS))
    return size, df


def main():
    pairs = EXAMPLES + [drawn_case() for _ in range(DRAWS)]
    cases = [{"x": sign * size, "df": df, "cdf": float(cdf(sign * size, df))} for size, df in pairs for sign in (1, -1)]
    FIXTURE.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
    print(f"{len(cases)} cases -> {FIXTURE}")


if __name__ == "__main__":
    main()
