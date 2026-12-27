# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for binomial identity fits without a constant whose only start inside the range is narrow.

Writes tests/engine/fixtures/glm-identity-start-reference.json, which tests/engine/test_glmNoConstantStart.ts compares
GLM's coefficients and standard errors against. Each case's rows are (successes, x, z, trials); its maximum solves the
score equations Σ T(s/T − μ)/(μ(1 − μ))·(x, z) = 0, from a start with every mean inside by Fisher scoring, each step halved
until every mean is inside (0, 1), then Newton's method, and its standard errors are the square roots of the inverse
Fisher information Σ T·(x, z)(x, z)ᵀ/(μ(1 − μ)) there.
Regenerate with:  uv run tests/tools/generate_glm_identity_start_reference.py, then npx prettier --write on the fixture.
"""

import json
from pathlib import Path

import mpmath

PRECISION_BITS = 300
SCORING_STEPS = 200
NEWTON_STEPS = 40
HALVINGS = 200
NARROW_START = ["0.5", "0.1"]
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "glm-identity-start-reference.json"
# A row whose terms are tiny beside a negative z entry: only near-balanced coefficients keep its mean clear of 0.
NARROW_ROWS = [[5, 1, 0, 10], [5, 0, 1, 10], [0, 1.51e-8, -5e-10, 10], [160, 0, 0.5, 200]]
TALL_EXTRA_ROWS = 1000
# Codex's rows, nine successes in ten trials each, whose oriented program's simplex point misses its rows' tolerance.
MISSED_TOLERANCE_ROWS = [
    ("missed-tolerance-1", [[9, -0.5, -1e-10, 10], [9, 1e-8, 0.5, 10], [9, -1, -0.5, 10], [9, 0.5, 0.5, 10]], ["-0.5", "0.6"]),
    ("missed-tolerance-2", [[9, -0.5, -1e-10, 10], [9, 1e-8, 1, 10], [9, -1, -1, 10], [9, 1e-6, 0.5, 10]], ["-1", "0.5"]),
]
# Codex's rows, nine successes in ten trials each, as (x, z) columns, whose oriented program's rounded point has a mean
# at or below the margin where main's program's does not; each starts from main's answer to a few digits.
ROUNDED_POINT_COLUMNS = [
    ([1e-9, -1e-6, 0.1, 0.1], [-1e-8, -1e-6, 0, -0.1], ["2.06", "-7.67"]),
    ([-0.5, -1e-8, -1, -1], [1e-6, 1e-8, -1e-10, -0.5], ["-0.97", "0.65"]),
    ([1e-8, -1e-9, -1e-6, -1], [-1e-8, -0.5, -0.1, 1e-9], ["-0.76", "-1.94"]),
    ([-0.1, -1e-6, 1e-8, 1e-6], [-1e-10, -1e-6, -0.5, -1e-6], ["-1.12", "-1.95"]),
    ([1e-10, -1e-9, -0.1, 1e-8], [-1e-6, -0.5, -0.1, 0], ["0.98", "-1.95"]),
    ([0.1, 0.5, 0.1, 1e-8], [-1e-9, 1e-10, 1, -1e-9], ["1.93", "0.70"]),
    ([-1e-8, -0.1, -0.1, 1e-8], [-1e-8, -1e-8, 1, -0.5], ["-9.72", "-0.51"]),
]


def tall_rows() -> list[list[float]]:
    return NARROW_ROWS + [[8, 0, 0.5 + i / 10000, 10] for i in range(TALL_EXTRA_ROWS)]


def means_at(design, beta) -> list:
    return [row[0] * beta[0] + row[1] * beta[1] for row in design]


def weighted_matrix(design, weights) -> mpmath.matrix:
    return mpmath.matrix([[sum(w * row[j] * row[k] for w, row in zip(weights, design)) for k in (0, 1)] for j in (0, 1)])


def information(design, means, trials) -> mpmath.matrix:
    return weighted_matrix(design, [t / (m * (1 - m)) for t, m in zip(trials, means)])


def observed(design, means, shares, trials) -> mpmath.matrix:
    """Minus the score's derivative: Σ T·x·xᵀ·(1/v + (s/T − μ)(1 − 2μ)/v²) with v = μ(1 − μ)."""
    return weighted_matrix(design, [t * (1 / (m * (1 - m)) + (p - m) * (1 - 2 * m) / (m * (1 - m)) ** 2) for p, m, t in zip(shares, means, trials)])


def score(design, means, shares, trials) -> mpmath.matrix:
    terms = [t * (p - m) / (m * (1 - m)) for p, m, t in zip(shares, means, trials)]
    return mpmath.matrix([sum(term * row[k] for term, row in zip(terms, design)) for k in (0, 1)])


def inside(design, beta) -> bool:
    return all(0 < m < 1 for m in means_at(design, beta))


def damped(design, beta, move):
    for _ in range(HALVINGS):
        if inside(design, beta + move):
            return beta + move
        move = move / 2
    raise ValueError("no halving keeps every mean inside")


def fitted(name: str, rows: list[list[float]], start: list[str]) -> dict:
    design = [[mpmath.mpf(x), mpmath.mpf(z)] for _, x, z, _ in rows]
    trials = [mpmath.mpf(t) for *_, t in rows]
    shares = [mpmath.mpf(s) / t for (s, *_), t in zip(rows, trials)]
    beta = mpmath.matrix([mpmath.mpf(value) for value in start])
    assert inside(design, beta)
    for step in range(SCORING_STEPS + NEWTON_STEPS):
        means = means_at(design, beta)
        curvature = information(design, means, trials) if step < SCORING_STEPS else observed(design, means, shares, trials)
        beta = damped(design, beta, mpmath.lu_solve(curvature, score(design, means, shares, trials)))
    covariance = information(design, means_at(design, beta), trials) ** -1
    return {
        "name": name,
        "rows": rows,
        "coefficients": [float(beta[k]) for k in (0, 1)],
        "standardErrors": [float(mpmath.sqrt(covariance[k, k])) for k in (0, 1)],
    }


def main() -> None:
    mpmath.mp.prec = PRECISION_BITS
    cases = [fitted("narrow", NARROW_ROWS, NARROW_START), fitted("tall", tall_rows(), NARROW_START)]
    cases += [fitted(name, rows, start) for name, rows, start in MISSED_TOLERANCE_ROWS]
    cases += [
        fitted(f"rounded-point-{k + 1}", [[9, x, z, 10] for x, z in zip(xs, zs)], start) for k, (xs, zs, start) in enumerate(ROUNDED_POINT_COLUMNS)
    ]
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
