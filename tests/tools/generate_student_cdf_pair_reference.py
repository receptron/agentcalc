# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for Student's t CDF P(T ≤ x), x > 0, at an ordinary ν, and for ln Γ(a + ½) − ln Γ(a).

From ν = 0.03 up to the large-ν approximation the engine sums the tail ½·I_y(ν/2, ½) or the mass ½·I_x(½, ν/2) as
pairs and rounds once (student-cdf-pair-math.ts). Here, at 300 bits, with y = ν / (ν + x²): the tail by mpmath's
betainc where y < ½; elsewhere the mass x^½ (1 − x)^b / (½ B(½, b)) · 2F1(b + ½, 1; 3/2; x), b = ν/2, whose terms are
all positive (betainc's own series does not converge there for a large ν). A draw whose mass series would run past
MASS_TERMS_CAP terms is redrawn. Python's float of an mpf rounds correctly.

Writes tests/engine/fixtures/student-cdf-pair-reference.json, which tests/engine/test_studentCdfPair.ts compares
studentCdf and DIST against, with ln Γ(a + ½) − ln Γ(a) split into a double and the double nearest the rest.
Regenerate with:  uv run tests/tools/generate_student_cdf_pair_reference.py
"""

import json
import math
import random
from pathlib import Path

import mpmath

SEED = 351
PRECISION_BITS = 300
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "student-cdf-pair-reference.json"
HALF = mpmath.mpf(1) / 2
# ν from the route's lower bound to just below the engine's LARGE_DF, spread evenly in its logarithm.
FREEDOM_RANGE = (0.03, 1e8)
# x near the body, as a multiple of max(1, √ν)·e^u; and across the double range, as 10^u.
BODY_SPREAD = (-5, 3)
WIDE_EXPONENTS = (-300, 308)
WIDE_SHARE = 0.25
DRAWS = 240
MASS_TERMS_CAP = 20000
# #351's examples at ν ≥ 0.03; the bound itself; the largest double at a small ν; a ν just below LARGE_DF; x = 1.
EXAMPLES = [
    (0.2638176693893305, 0.04728730272795085),
    (0.5087586799604689, 0.16068140150505095),
    (1.4814568028530768, 11.403004021243953),
    (1.8309564765710478, 1475.9898400304792),
    (0.17, 0.03),
    (1.7976931348623157e308, 0.05),
    (2.5, 99999999.0),
    (1.0, 1.0),
]
# a for ln Γ(a + ½) − ln Γ(a): the tiny ones a fractional ν's quantile polish sees, the smallest the CDF route sees,
# either side of the asymptotic series' start, and large.
HALF_RISE_SHAPES = [1e-17, 1e-10, 1e-5, 0.015, 0.5, 1.0, 9.999, 10.0, 19.999999999999996, 20.0, 20.000000000000004]
HALF_RISE_SHAPES += [39.99999999999999, 40.0, 40.00000000000001, 1000.5, 5e7]
HALF_RISE_DRAWS = 40

mpmath.mp.prec = PRECISION_BITS
rng = random.Random(SEED)


def mass_terms(x, b):
    """A rough size of the mass series, past the peak its terms rise to while n·(1 − x) < (b + ½)·x − 3/2."""
    return float((b + HALF) * x / (1 - x)) + 1


def cdf(x, df):
    """P(T ≤ x) for x > 0, or None where the reference series would be too long."""
    x = mpmath.mpf(x)
    df = mpmath.mpf(df)
    y = df / (df + x * x)
    if y < HALF:
        return 1 - HALF * mpmath.betainc(df / 2, HALF, 0, y, regularized=True)
    share = x * x / (df + x * x)
    b = df / 2
    if mass_terms(share, b) > MASS_TERMS_CAP:
        return None
    front = mpmath.sqrt(share) * (1 - share) ** b / (HALF * mpmath.beta(HALF, b))
    return HALF + HALF * front * mpmath.hyp2f1(b + HALF, 1, 1 + HALF, share, maxterms=4 * MASS_TERMS_CAP)


def drawn_pair():
    low, high = FREEDOM_RANGE
    df = math.exp(rng.uniform(math.log(low), math.log(high)))
    if rng.random() < WIDE_SHARE:
        return 10 ** rng.uniform(*WIDE_EXPONENTS), df
    return max(1.0, math.sqrt(df)) * math.exp(rng.uniform(*BODY_SPREAD)), df


def case(x, df):
    answer = cdf(x, df)
    return None if answer is None else {"x": x, "df": df, "cdf": float(answer)}


def drawn_cases():
    cases = []
    while len(cases) < DRAWS:
        found = case(*drawn_pair())
        if found is not None:
            cases.append(found)
    return cases


def half_rise(a):
    value = mpmath.loggamma(mpmath.mpf(a) + HALF) - mpmath.loggamma(mpmath.mpf(a))
    high = float(value)
    return {"a": a, "hi": high, "lo": float(value - high)}


def main():
    cases = [case(x, df) for x, df in EXAMPLES] + drawn_cases()
    assert all(found is not None for found in cases)
    shapes = HALF_RISE_SHAPES + [math.exp(rng.uniform(math.log(0.015), math.log(5e7))) for _ in range(HALF_RISE_DRAWS)]
    payload = {"seed": SEED, "cases": cases, "halfRise": [half_rise(a) for a in shapes]}
    FIXTURE.write_text(json.dumps(payload, indent=1) + "\n")
    print(f"{len(cases)} cases -> {FIXTURE}")


if __name__ == "__main__":
    main()
