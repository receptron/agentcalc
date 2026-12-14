# /// script
# requires-python = ">=3.10"
# dependencies = ["scipy==1.18.1", "numpy==2.5.5", "pandas==3.1.2", "pingouin==0.7.0", "mpmath==1.3.0"]
# ///
"""Reference answers for PARTIAL.CORREL and CORREL.CI.

Writes tests/engine/fixtures/partial-correlation-reference.json, which tests/engine/test_partialCorrelation.ts
compares the engine against.

r is worked in exact rational arithmetic from the doubles given: x's and y's residuals after projecting out an
intercept and the covariates (Gram-Schmidt over fractions, so collinear covariates simply add nothing), and r the
correlation of those residuals, its root taken in high precision. Spearman works the same on average ranks. p is
the two-sided I_{1-r^2}((n - k - 2)/2, 1/2) from the exact 1 - r^2. The interval is Fisher's z at the double r,
tanh(atanh(r) +- h/sqrt(m - 3)), in high precision, with m = n - k for PARTIAL.CORREL and m = n for CORREL.CI,
and m <= 3 the whole range (-1, 1).

Each answer is then checked against the libraries: PARTIAL.CORREL against pingouin.partial_corr (r and p
closely; the interval within the rounding pingouin's compute_esci applies once its display rounding is turned
off; a Spearman interval is left out, as the issue asks), and CORREL.CI against
scipy.stats.pearsonr(...).confidence_interval.
Regenerate with:  uv run tests/tools/generate_partial_correlation_reference.py
"""

import json
from fractions import Fraction
from pathlib import Path

import mpmath
import numpy as np
import pandas as pd
import pingouin as pg
from scipy import stats

SEED = 77
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "partial-correlation-reference.json"
PRECISION_BITS = 300
R_TOLERANCE = 1e-9
P_TOLERANCE = 1e-8
PINGOUIN_INTERVAL_DECIMALS = 6
SCIPY_INTERVAL_TOLERANCE = 1e-12
PARTIAL_CONFIDENCE = 0.95

mpmath.mp.prec = PRECISION_BITS


def dot(u, v):
    return sum((a * b for a, b in zip(u, v)), Fraction(0))


def residual(values, basis):
    """values less their projection on the orthogonal basis."""
    out = list(values)
    for b in basis:
        scale = dot(out, b) / dot(b, b)
        out = [o - scale * e for o, e in zip(out, b)]
    return out


def orthogonal_basis(columns):
    basis = []
    for column in columns:
        v = residual(column, basis)
        if any(e != 0 for e in v):
            basis.append(v)
    return basis


def average_ranks(values):
    order = sorted(values)
    return [Fraction(2 * order.index(v) + order.count(v) + 1, 2) for v in values]


def exact_r(x, y, covariates):
    """r as a high-precision number, from the residuals on an intercept and the covariates."""
    n = len(x)
    basis = orthogonal_basis([[Fraction(1)] * n] + covariates)
    rx, ry = residual(x, basis), residual(y, basis)
    cross, sx, sy = dot(rx, ry), dot(rx, rx), dot(ry, ry)
    square = cross * cross / (sx * sy)
    root = mpmath.sqrt(mpmath.mpf(square.numerator) / square.denominator)
    return (root if cross >= 0 else -root), square


def two_sided_p(square, dof):
    complement = 1 - square
    if complement == 0:
        return 0.0
    x = mpmath.mpf(complement.numerator) / complement.denominator
    return float(mpmath.betainc(mpmath.mpf(dof) / 2, mpmath.mpf(1) / 2, 0, x, regularized=True))


def normal_quantile(p):
    return mpmath.sqrt(2) * mpmath.erfinv(2 * mpmath.mpf(p) - 1)


def fisher_interval(r, pairs, confidence, alternative):
    if pairs <= 3:
        return -1.0, 1.0
    z = mpmath.atanh(mpmath.mpf(r))
    se = 1 / mpmath.sqrt(pairs - 3)
    if alternative == "two-sided":
        reach = normal_quantile(mpmath.mpf(1) / 2 + mpmath.mpf(confidence) / 2) * se
        return float(mpmath.tanh(z - reach)), float(mpmath.tanh(z + reach))
    reach = normal_quantile(confidence) * se
    if alternative == "less":
        return -1.0, float(mpmath.tanh(z + reach))
    return float(mpmath.tanh(z - reach)), 1.0


def close(actual, expected, tolerance):
    return abs(actual - expected) <= tolerance * abs(expected) + 1e-300


def partial_case(columns, method):
    x, y, *covariates = columns
    exact = [[Fraction(v) for v in column] for column in columns]
    if method == "spearman":
        exact = [average_ranks(column) for column in exact]
    n, k = len(x), len(covariates)
    root, square = exact_r(exact[0], exact[1], exact[2:])
    r = float(root)
    p = two_sided_p(square, n - k - 2)
    names = ["x", "y"] + [f"z{i}" for i in range(k)]
    frame = pd.DataFrame(dict(zip(names, columns)))
    pg.options["round.column.CI95"] = None
    answer = pg.partial_corr(frame, "x", "y", covar=names[2:], method=method).iloc[0]
    assert answer["n"] == n
    assert close(answer["r"], r, R_TOLERANCE), (answer["r"], r)
    if not np.isclose(answer["r"] ** 2, 1):
        assert close(answer["p_val"], p, P_TOLERANCE), (answer["p_val"], p)
    case = {"function": "PARTIAL.CORREL", "method": method, "columns": columns, "n": n, "r": r, "p": p}
    if method == "pearson":
        lower, upper = fisher_interval(r, n - k, PARTIAL_CONFIDENCE, "two-sided")
        slack = 0.5 * 10**-PINGOUIN_INTERVAL_DECIMALS + 1e-12
        assert all(abs(a - b) <= slack for a, b in zip(answer["CI95"], (lower, upper))), (answer["CI95"], lower, upper)
        case.update(lower=lower, upper=upper)
    return case


def interval_case(x, y, confidence, alternative):
    root, _ = exact_r([Fraction(v) for v in x], [Fraction(v) for v in y], [])
    r = float(root)
    lower, upper = fisher_interval(r, len(x), confidence, alternative)
    scipy_interval = stats.pearsonr(x, y, alternative=alternative).confidence_interval(confidence)
    for theirs, ours in zip((scipy_interval.low, scipy_interval.high), (lower, upper)):
        assert close(float(theirs), ours, SCIPY_INTERVAL_TOLERANCE), (theirs, ours)
    return {"function": "CORREL.CI", "columns": [x, y], "confidence": confidence, "alternative": alternative, "lower": lower, "upper": upper}


def correlated_columns(rng, n, k, strength, integers=False):
    covariates = [rng.normal(size=n) for _ in range(k)]
    shared = sum(covariates, np.zeros(n))
    x = shared + rng.normal(size=n)
    y = strength * x + shared + rng.normal(size=n)
    columns = [x, y, *covariates]
    if integers:
        return [[float(v) for v in np.round(2 * column)] for column in columns]
    return [[float(v) for v in np.round(column, 4)] for column in columns]


def partial_cases(rng):
    cases = []
    for n, k, strength in [(6, 1, 0.5), (10, 2, 1.0), (25, 1, -0.3), (25, 3, 0.0), (60, 2, 2.0), (5, 2, 1.0)]:
        columns = correlated_columns(rng, n, k, strength)
        cases += [partial_case(columns, "pearson"), partial_case(columns, "spearman")]
    tied = correlated_columns(rng, 20, 2, 0.7, integers=True)
    cases.append(partial_case(tied, "spearman"))
    x, y, z = correlated_columns(rng, 15, 1, 0.8)
    cases.append(partial_case([x, y, z, [2 * v for v in z]], "pearson"))
    return cases


def interval_cases(rng):
    cases = []
    for n, strength in [(2, 1.0), (3, 0.5), (4, 0.5), (8, -1.0), (30, 0.2), (200, 3.0)]:
        x, y = correlated_columns(rng, n, 0, strength)
        for confidence in (0.95, 0.9, 0.5, 0.999):
            for alternative in ("two-sided", "less", "greater"):
                cases.append(interval_case(x, y, confidence, alternative))
    return cases


def main():
    rng = np.random.default_rng(SEED)
    cases = partial_cases(rng) + interval_cases(rng)
    FIXTURE.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {FIXTURE}")


if __name__ == "__main__":
    main()
