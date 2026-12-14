# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for correlations within rounding of ±1, where 1 − r² formed from a rounded r is 0.

Writes tests/engine/fixtures/correlation-complement-reference.json, which
tests/engine/test_correlationComplement.ts compares CORREL.TEST, PARTIAL.CORREL and CORREL.CI against.

Every answer comes from exact arithmetic on the doubles the engine reads: 1 − r² as a fraction (the residual
of y after projecting out the intercept, the covariates and x, over y's own residual), its two-sided p as
I_{1−r²}((n − 2)/2, ½) by mpmath's betainc, and the Fisher interval from atanh(r) = ½ ln((1 + r)/(1 − r)) at
the exact r. scipy and pingouin are not used: their r is rounded before 1 − r² is formed, which is the loss
the engine no longer has.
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
SMALL_SCALES = [2.0**-10, 2.0**-20, 2.0**-30, 2.0**-40, 2.0**-48]
CONFIDENCES = [(0.95, "two-sided"), (1e-100, "less"), (0.999, "greater")]

mpmath.mp.prec = PRECISION_BITS
rng = random.Random(SEED)


def dot(u, v):
    return sum((a * b for a, b in zip(u, v)), Fraction(0))


def residual(values, basis):
    """`values` less their projection on the orthogonal `basis`."""
    out = list(values)
    for direction in basis:
        square = dot(direction, direction)
        out = [a - dot(direction, out) / square * b for a, b in zip(out, direction)]
    return out


def orthogonal_basis(columns):
    basis = []
    for column in columns:
        rest = residual(column, basis)
        if any(rest):
            basis.append(rest)
    return basis


def exact_correlation(x, y, covariates):
    """The partial r of x and y given the covariates (none: Pearson's r), and 1 − r², from the exact doubles."""
    n = len(x)
    exact = lambda column: [Fraction(v) for v in column]
    basis = orthogonal_basis([[Fraction(1)] * n] + [exact(c) for c in covariates])
    rx, ry = residual(exact(x), basis), residual(exact(y), basis)
    cross, xx, yy = dot(rx, ry), dot(rx, rx), dot(ry, ry)
    complement = 1 - cross * cross / (xx * yy)
    root = mpmath.sqrt(1 - to_mp(complement))
    return (root if cross >= 0 else -root), complement


def to_mp(fraction):
    return mpmath.mpf(fraction.numerator) / fraction.denominator


def two_sided_p(complement, dof):
    return float(mpmath.betainc(mpmath.mpf(dof) / 2, mpmath.mpf(1) / 2, 0, to_mp(complement), regularized=True))


def normal_quantile(p):
    return mpmath.sqrt(2) * mpmath.erfinv(2 * mpmath.mpf(p) - 1)


def fisher_interval(r, complement, pairs, confidence, alternative):
    if complement == 0:
        z = mpmath.inf if r > 0 else -mpmath.inf
    else:
        z = (mpmath.log(1 + abs(r)) - mpmath.log(to_mp(complement)) / 2) * mpmath.sign(r)
    se = 1 / mpmath.sqrt(pairs - 3)
    bound = lambda shift: 1.0 if z == mpmath.inf else -1.0 if z == -mpmath.inf else float(mpmath.tanh(z + shift))
    if alternative == "two-sided":
        reach = normal_quantile(mpmath.mpf(1) / 2 + mpmath.mpf(confidence) / 2) * se
        return [bound(-reach), bound(reach)]
    reach = normal_quantile(confidence) * se
    return [-1.0, bound(reach)] if alternative == "less" else [bound(-reach), 1.0]


def centred_integers(n, spread):
    values = [rng.randint(-spread, spread) for _ in range(n - 1)]
    return values + [-sum(values)]


def orthogonal_to(columns, n):
    """A direction of largest magnitude 1 with (to rounding) zero sum and zero dot product with each column."""
    candidate = [Fraction(rng.randint(-9, 9)) for _ in range(n)]
    rest = residual(candidate, orthogonal_basis([[Fraction(1)] * n] + [[Fraction(v) for v in c] for c in columns]))
    largest = max(abs(value) for value in rest)
    return [float(value / largest) for value in rest]


def near_collinear(n, scale, sign):
    """x, and y = sign·x + scale·d with d orthogonal to x: r is ±1 to within scale² of the spreads."""
    x = centred_integers(n, 50)
    d = orthogonal_to([x], n)
    return x, [sign * a + scale * b for a, b in zip(x, d)]


def test_case(x, y):
    _, complement = exact_correlation(x, y, [])
    return {"x": x, "y": y, "complement": float(complement), "p": two_sided_p(complement, len(x) - 2)}


def partial_case(x, y, covariate):
    r, complement = exact_correlation(x, y, [covariate])
    return {"x": x, "y": y, "covariate": covariate, "r": float(r), "complement": float(complement), "p": two_sided_p(complement, len(x) - 3)}


def interval_case(x, y, confidence, alternative):
    r, complement = exact_correlation(x, y, [])
    return {"x": x, "y": y, "confidence": confidence, "alternative": alternative, "bounds": fisher_interval(r, complement, len(x), confidence, alternative)}


def main():
    tests, partials, intervals = [], [], []
    tests.append(test_case([1, -1, 0, 0], [1, -1, 1.4e-8, -1.4e-8]))  # the issue's example
    for scale in SMALL_SCALES:
        for sign in (1, -1):
            x, y = near_collinear(rng.randint(4, 30), scale, sign)
            tests.append(test_case(x, y))
            intervals.append(interval_case(x, y, *rng.choice(CONFIDENCES)))
            covariate = orthogonal_to([x, y], len(x))
            shifted = [a + 3 * c for a, c in zip(x, covariate)]
            partials.append(partial_case(shifted, [b - 2 * c for b, c in zip(y, covariate)], covariate))
    proportional = ([96, -96, 25, -25], [96e9, -96e9, 25e9, -25e9])  # exactly collinear: the issue's second example
    tests.append(test_case(*proportional))
    for confidence, alternative in CONFIDENCES:
        intervals.append(interval_case(*proportional, confidence, alternative))
    cases = [{"kind": kind, **case} for kind, group in [("test", tests), ("partial", partials), ("interval", intervals)] for case in group]
    FIXTURE.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
    print(f"{len(tests)} tests, {len(partials)} partials, {len(intervals)} intervals -> {FIXTURE}")


if __name__ == "__main__":
    main()
