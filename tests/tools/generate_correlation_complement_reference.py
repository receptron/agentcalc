# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for correlations within rounding of ±1, where 1 − r² formed from a rounded r is 0.

Writes tests/engine/fixtures/correlation-complement-reference.json, which
tests/engine/test_correlationComplement.ts compares CORREL.TEST and CORREL.CI against.

Every answer comes from exact arithmetic on the doubles the engine reads: 1 − r² as a fraction, rounded once
(Python's float of a Fraction rounds correctly), its two-sided p as I_{1−r²}((n − 2)/2, ½) by mpmath's betainc,
and the Fisher interval from atanh(r) = sign·(ln(1 + |r|) − ½ ln(1 − r²)) at the exact 1 − r². scipy is not
used: its r is rounded before 1 − r² is formed, which is the loss the engine no longer has.
Regenerate with:  uv run tests/tools/generate_correlation_complement_reference.py
"""

import json
import random
from fractions import Fraction
from pathlib import Path

import mpmath

SEED = 119
PRECISION_BITS = 400
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "correlation-complement-reference.json"
SMALL_SCALES = [2.0**-10, 2.0**-20, 2.0**-30, 2.0**-40, 2.0**-48, 2.0**-60]
CONFIDENCES = [(0.95, "two-sided"), (1e-100, "less"), (0.999, "greater")]
SENSITIVE_CONFIDENCE = 1e-300
# A one-sided bound placed this far inside atanh(r) lands mid-range, where it moves with every digit of 1 − r².
SENSITIVE_OFFSET = mpmath.mpf(1) / 2
# 1 − 2p near p = 1e-300 needs about a thousand bits; erfinv is worked with these.
QUANTILE_BITS = 4096

mpmath.mp.prec = PRECISION_BITS
rng = random.Random(SEED)


def exact_complement(x, y):
    """1 − r² of the exact doubles, and the sign of r."""
    xs, ys = [Fraction(v) for v in x], [Fraction(v) for v in y]
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    cross = sum((a - mx) * (b - my) for a, b in zip(xs, ys))
    spreads = sum((a - mx) ** 2 for a in xs) * sum((b - my) ** 2 for b in ys)
    return 1 - cross * cross / spreads, (1 if cross >= 0 else -1)


def to_mp(fraction):
    return mpmath.mpf(fraction.numerator) / fraction.denominator


def two_sided_p(complement, dof):
    return float(mpmath.betainc(mpmath.mpf(dof) / 2, mpmath.mpf(1) / 2, 0, to_mp(complement), regularized=True))


def normal_quantile(p):
    with mpmath.workprec(QUANTILE_BITS):
        return +(mpmath.sqrt(2) * mpmath.erfinv(2 * mpmath.mpf(p) - 1))


def fisher_z(complement, sign):
    q = to_mp(complement)
    return (mpmath.log(1 + mpmath.sqrt(1 - q)) - mpmath.log(q) / 2) * sign


def fisher_interval(complement, sign, pairs, confidence, alternative):
    z = mpmath.inf * sign if complement == 0 else fisher_z(complement, sign)
    se = 1 / mpmath.sqrt(pairs - 3)
    bound = lambda shift: float(sign) if abs(z) == mpmath.inf else float(mpmath.tanh(z + shift))
    if alternative == "two-sided":
        reach = normal_quantile(mpmath.mpf(1) / 2 + mpmath.mpf(confidence) / 2) * se
        return [bound(-reach), bound(reach)]
    reach = normal_quantile(confidence) * se
    return [-1.0, bound(reach)] if alternative == "less" else [bound(-reach), 1.0]


def centred_integers(n, spread):
    values = [rng.randint(-spread, spread) for _ in range(n - 1)]
    return values + [-sum(values)]


def orthogonal_direction(x):
    """A direction of largest magnitude 1 with (to rounding) zero sum and zero dot product with x."""
    n = len(x)
    candidate = [Fraction(rng.randint(-9, 9)) for _ in range(n)]
    for column in ([Fraction(1)] * n, [Fraction(v) for v in x]):
        mean_free = column if column[0] == 1 else [v - sum(column) / n for v in column]
        square = sum(v * v for v in mean_free)
        along = sum(a * b for a, b in zip(candidate, mean_free)) / square
        candidate = [a - along * b for a, b in zip(candidate, mean_free)]
    largest = max(abs(value) for value in candidate)
    return [float(value / largest) for value in candidate]


def near_collinear(n, scale, sign):
    """x, and y = sign·x + scale·d with d orthogonal to x: r is ±1 to within scale² of the spreads."""
    x = centred_integers(n, 50)
    d = orthogonal_direction(x)
    return x, [sign * a + scale * b for a, b in zip(x, d)]


def test_case(x, y):
    complement, _ = exact_complement(x, y)
    magnitude = float(mpmath.sqrt(1 - to_mp(complement)))  # |r|, rounded once from 400 bits
    return {"kind": "test", "x": x, "y": y, "complement": float(complement), "magnitude": magnitude, "p": two_sided_p(complement, len(x) - 2)}


def interval_case(x, y, confidence, alternative):
    complement, sign = exact_complement(x, y)
    bounds = fisher_interval(complement, sign, len(x), confidence, alternative)
    return {"kind": "interval", "x": x, "y": y, "confidence": confidence, "alternative": alternative, "bounds": bounds}


def sensitive_interval(x, y):
    """The one-sided interval whose bound on r's side lands mid-range, where the double confidence allows it."""
    complement, sign = exact_complement(x, y)
    confidence = float(mpmath.ncdf(-(abs(fisher_z(complement, sign)) - SENSITIVE_OFFSET) * mpmath.sqrt(len(x) - 3)))
    return [interval_case(x, y, confidence, "less" if sign > 0 else "greater")] if confidence > 0 else []


def main():
    cases = [test_case([1, -1, 0, 0], [1, -1, 1.4e-8, -1.4e-8])]  # the issue's example
    for scale in SMALL_SCALES:
        for sign in (1, -1):
            x, y = near_collinear(rng.randint(4, 30), scale, sign)
            cases += [test_case(x, y), interval_case(x, y, *rng.choice(CONFIDENCES))]
            cases += sensitive_interval(*near_collinear(rng.randint(4, 6), scale, sign))
    tiny = ([1, -1, 0, 0], [1, -1, 1e-16, -1e-16])
    cases += [test_case(*tiny), interval_case(*tiny, SENSITIVE_CONFIDENCE, "less")]
    # Three pairs, where p = (2/π)·atan(d/√3) is representable though 1 − r² is below the doubles.
    cases += [test_case([1, -1, 0], [1, -1, d]) for d in (1e-161, 1e-200)]
    # A zero reach (confidence ½, one-sided) leaves the bound at r itself, which rounds to 1 here.
    cases.append(interval_case([1, -1, 0, 0], [1, -1, 1e-8, -1e-8], 0.5, "less"))
    for x in ([96, -96, 25, -25], [78725, 17854, 49531, 23136]):  # exact ratios: the issue's second example and another
        y = [v * 1e9 for v in x]
        cases.append(test_case(x, y))
        cases += [interval_case(x, y, confidence, alternative) for confidence, alternative in CONFIDENCES]
    FIXTURE.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
    print(f"{len(cases)} cases -> {FIXTURE}")


if __name__ == "__main__":
    main()
