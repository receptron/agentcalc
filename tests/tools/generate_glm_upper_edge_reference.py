# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for a binomial identity fit whose mean lies within ulps of 1.

Writes tests/engine/fixtures/glm-upper-edge-reference.json, which tests/engine/test_glmFailureSide.ts compares GLM's
coefficients and standard errors against in both orientations (the failures' fit is 1 − μ: its constant 1 − β₀, its
slope −β₁, its standard errors the same). Each case's maximum solves the score equations
Σ T(s/T − μ)/(μ(1 − μ))·x = 0 (Fisher scoring, then Newton's method) at enough digits that 1 − μ keeps all of its
own, and its standard errors are the square roots of the inverse Fisher information Σ T·x·xᵀ/(μ(1 − μ)) there.
Regenerate with:  uv run tests/tools/generate_glm_upper_edge_reference.py
"""

import json
from pathlib import Path

import mpmath

PRECISION_BITS = 400
# Fisher scoring brings the fit near its maximum, slowly by the edge; Newton's method then settles it to every digit.
SCORING_STEPS = 400
NEWTON_STEPS = 40
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "glm-upper-edge-reference.json"
TRIALS = 1e15
CASES = [{"successes": [TRIALS - 1, 3e14, 4e14], "xs": [0.0, 1.0, 2.0]}]


def fitted(successes: list[float], xs: list[float]) -> dict:
    trials = mpmath.mpf(TRIALS)
    shares = [mpmath.mpf(count) / trials for count in successes]
    design = [[mpmath.mpf(1), mpmath.mpf(x)] for x in xs]
    beta = mpmath.lu_solve(least_squares_normal(design), least_squares_right(design, shares))
    for step in range(SCORING_STEPS + NEWTON_STEPS):
        means = [row[0] * beta[0] + row[1] * beta[1] for row in design]
        curvature = information(design, means, trials) if step < SCORING_STEPS else observed(design, means, shares, trials)
        beta += mpmath.lu_solve(curvature, score(design, means, shares, trials))
    means = [row[0] * beta[0] + row[1] * beta[1] for row in design]
    covariance = information(design, means, trials) ** -1
    return {
        "successes": successes,
        "trials": TRIALS,
        "xs": xs,
        "coefficients": [float(beta[k]) for k in (0, 1)],
        "failureCoefficients": [float(1 - beta[0]), float(-beta[1])],
        "standardErrors": [float(mpmath.sqrt(covariance[k, k])) for k in (0, 1)],
    }


def information(design, means, trials) -> mpmath.matrix:
    weights = [trials / (mean * (1 - mean)) for mean in means]
    return mpmath.matrix([[sum(w * row[j] * row[k] for w, row in zip(weights, design)) for k in (0, 1)] for j in (0, 1)])


def observed(design, means, shares, trials) -> mpmath.matrix:
    """Minus the score's derivative: Σ T·x·xᵀ·(1/v + (s/T − μ)(1 − 2μ)/v²) with v = μ(1 − μ)."""
    weights = [trials * (1 / (m * (1 - m)) + (share - m) * (1 - 2 * m) / (m * (1 - m)) ** 2) for share, m in zip(shares, means)]
    return mpmath.matrix([[sum(w * row[j] * row[k] for w, row in zip(weights, design)) for k in (0, 1)] for j in (0, 1)])


def score(design, means, shares, trials) -> mpmath.matrix:
    terms = [trials * (share - mean) / (mean * (1 - mean)) for share, mean in zip(shares, means)]
    return mpmath.matrix([sum(term * row[k] for term, row in zip(terms, design)) for k in (0, 1)])


def least_squares_normal(design) -> mpmath.matrix:
    return mpmath.matrix([[sum(row[j] * row[k] for row in design) for k in (0, 1)] for j in (0, 1)])


def least_squares_right(design, shares) -> mpmath.matrix:
    return mpmath.matrix([sum(share * row[k] for share, row in zip(shares, design)) for k in (0, 1)])


def main() -> None:
    mpmath.mp.prec = PRECISION_BITS
    cases = [fitted(case["successes"], case["xs"]) for case in CASES]
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
