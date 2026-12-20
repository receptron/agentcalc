# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for Student's t CDF P(T ≤ x) at a small ν, on both sides of x = 0.

For x > 0 the engine forms it as ½ + P(0 < T < x) rather than 1 − P(T > x), which rounded a second time and kept
only the tail's absolute digits; for x < 0 it is the upper tail P(T > |x|), unchanged. With q = ½·I_y(ν/2, ½),
y = ν / (ν + x²), by mpmath's betainc at 400 bits, the answer is q for x ≤ 0 and 1 − q for x > 0; Python's float of
an mpf rounds correctly. Each case also carries ln(x²/ν) and ln y, each split into its double and the double nearest
what that one left out, which the mass reads past its turn.

Writes tests/engine/fixtures/student-lower-tail-reference.json, which tests/engine/test_studentLowerTail.ts compares
studentCdf, studentUpperTail and DIST against, and student-quantile-edge-reference.json, the mass at the largest
double that the t quantile's search compares with its target.
Regenerate with:  uv run tests/tools/generate_student_lower_tail_reference.py
"""

import json
import math
import random
import sys
from pathlib import Path

import mpmath

SEED = 165
PRECISION_BITS = 400
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "student-lower-tail-reference.json"
EDGE_FIXTURE = FIXTURE.with_name("student-quantile-edge-reference.json")
HALF = mpmath.mpf(1) / 2
# ν below the engine's bound for the mass, CENTRAL_MASS_DF_BELOW, spread evenly in their exponent.
FREEDOM_EXPONENTS = (-15, math.log10(0.03))
# |x| from far below to far above 1: at a tiny ν the tail stays near ½ across the whole double range.
SMALL_X_EXPONENTS = (-20, 1)
WIDE_X_EXPONENTS = (-300, 300)
DRAWS = 120
# #165's example, DIST("t", 1E129, {1E-13, 0, 1}, "cdf") and the SF at −1E129, first; then a central tail where the
# mass, before it kept its pairs, was a unit from the rounded value and 1 − tail on it; then the large x where the mass, its ln y rounded
# at hundreds, was more than a unit away; then #351's example, far off through 1 − tail; then a ν just below the bound
# near x ≈ √ν, where the mass's own incomplete beta is furthest off below the bound.
EXAMPLES = [
    (1e129, 1e-13),
    (1e300, 0.000089),
    (1.2876902234042757e240, 0.0008977466995),
    (0.05983624812934589, 0.00044358751625926137),
    (0.20721618254708615, 0.02966989999965611),
]
# The t quantile's search decides from the mass at the largest double whether its root is a double at all. The first q
# and its lower neighbour sit either side of that mass; the next two had a mass rounded onto ½ − q with the exact one
# below it; the next four have a mass that rounds to ½ − q exactly, two with the exact one below and two above; the
# last two take a ν small enough that ν/2 times ln(1 − x) is below the Taylor switch of e^x − 1.
EDGE_QUANTILES = [
    (0.38678181922214155, 0.000359368),
    (math.nextafter(0.38678181922214155, 0), 0.000359368),
    (0.33549719645228177, 0.0005586432),
    (0.35319041252538746, 0.0004866384),
    (0.3508522445740983, 0.0004959439294426807),
    (0.4617566370054007, 0.0001112825760632453),
    (0.4145948838416678, 0.00026211372736870977),
    (0.4648532331892358, 0.00010192879552486547),
    (0.49999, 1e-10),
    (0.49999, 1e-20),
]

mpmath.mp.prec = PRECISION_BITS
rng = random.Random(SEED)


def cdf(x, df):
    """P(T ≤ x) for the double x and ν."""
    x = mpmath.mpf(x)
    df = mpmath.mpf(df)
    upper = HALF * mpmath.betainc(df / 2, HALF, 0, df / (df + x * x), regularized=True)
    return 1 - upper if x > 0 else upper


def split(value):
    """A precise value as its double and the double nearest the rest."""
    high = float(value)
    return high, float(value - high)


def logs(x, df):
    """ln(x²/ν) and ln(ν/(ν + x²)), each split."""
    x = mpmath.mpf(x)
    df = mpmath.mpf(df)
    ratio = 2 * mpmath.log(x) - mpmath.log(df)
    return split(ratio), split(-mpmath.log1p(mpmath.exp(ratio)))


def case(x, df):
    (ratio, ratio_low), (complement, complement_low) = logs(abs(x), df)
    return {
        "x": x,
        "df": df,
        "cdf": float(cdf(x, df)),
        "logRatio": ratio,
        "logRatioLow": ratio_low,
        "logComplement": complement,
        "logComplementLow": complement_low,
    }


def edge(q, df):
    """The mass P(0 < T < t) at the largest double, split, and whether it reaches ½ − q, so the root at q is a double."""
    largest = mpmath.mpf(sys.float_info.max)
    df = mpmath.mpf(df)
    mass = HALF - HALF * mpmath.betainc(df / 2, HALF, 0, df / (df + largest * largest), regularized=True)
    high, low = split(mass)
    return {"q": q, "df": float(df), "massAtLargest": high, "massAtLargestLow": low, "rootIsDouble": bool(mass >= HALF - mpmath.mpf(q))}


def drawn_case():
    df = 10 ** rng.uniform(*FREEDOM_EXPONENTS)
    size = 10 ** rng.uniform(*(SMALL_X_EXPONENTS if rng.random() < HALF else WIDE_X_EXPONENTS))
    return size, df


def main():
    pairs = EXAMPLES + [drawn_case() for _ in range(DRAWS)]
    cases = [case(sign * size, df) for size, df in pairs for sign in (1, -1)]
    FIXTURE.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
    EDGE_FIXTURE.write_text(json.dumps({"cases": [edge(q, df) for q, df in EDGE_QUANTILES]}, indent=1) + "\n")
    print(f"{len(cases)} cases -> {FIXTURE}")


if __name__ == "__main__":
    main()
