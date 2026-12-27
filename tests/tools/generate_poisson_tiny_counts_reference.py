# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for a Poisson log fit without a constant over counts far below 1, at x in its own units.

Writes tests/engine/fixtures/poisson-tiny-counts-reference.json, which tests/engine/test_poissonTinyCounts.ts compares
POISSON.REG's and GLM's coefficients and standard errors against. Each table's maximum solves the score equations
Σ (y − e^(x·β))·x = 0 by Newton's method with step halving on the log-likelihood, from coefficients of 0, at enough
digits that every mean keeps its own. Its standard errors are the square roots of the inverse Fisher information
Σ e^(x·β)·x·xᵀ there. Each double in a table is read exactly.
Regenerate with:  uv run tests/tools/generate_poisson_tiny_counts_reference.py, then
                  npx prettier --write tests/engine/fixtures/poisson-tiny-counts-reference.json
"""

import json
from pathlib import Path

import mpmath

PRECISION_BITS = 400
NEWTON_STEPS = 2000
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "poisson-tiny-counts-reference.json"
# Rows as [y, x1, x2], from #720's two tables.
TABLES = [
    ("t1", [[0, -0.24, 2.84], [7e-144, 0.69, 2.75], [2e-144, 2.08, 1.09]]),
    ("t2", [[7e-234, 2.37, 0.35], [3e-234, 1.92, 0], [0, -0.12, 1.28], [0, -0.48, 2.41], [6e-234, 2.26, 0.06]]),
    # A row with no predictor, whose mean is the largest, beside counts whose information is below the doubles' floor.
    ("t3", [[0, -0.24, 2.84], [4.900000000000001e-162, 0.69, 2.75], [1.3999999999999999e-162, 2.08, 1.09], [0, 0, 0]]),
    # The zero count's mean is below the normal doubles at the maximum, by less than the doubles' rounding of η.
    ("t4", [[1.4916681462400264e-154, 1, 2], [1.4916681462400264e-154, -2, -1], [0, 1, 3]]),
]


def exact(value):
    return mpmath.mpf(float(value))


def etas(rows, beta):
    return [beta[0] * exact(x1) + beta[1] * exact(x2) for _, x1, x2 in rows]


def log_likelihood(rows, beta):
    return sum(exact(y) * eta - mpmath.exp(eta) for (y, _, _), eta in zip(rows, etas(rows, beta)))


def score(rows, beta) -> mpmath.matrix:
    total = mpmath.matrix(2, 1)
    for (y, x1, x2), eta in zip(rows, etas(rows, beta)):
        residual = exact(y) - mpmath.exp(eta)
        total[0] += residual * exact(x1)
        total[1] += residual * exact(x2)
    return total


def fisher(rows, beta) -> mpmath.matrix:
    total = mpmath.matrix(2, 2)
    for (_, x1, x2), eta in zip(rows, etas(rows, beta)):
        design = [exact(x1), exact(x2)]
        for j in range(2):
            for k in range(2):
                total[j, k] += mpmath.exp(eta) * design[j] * design[k]
    return total


def damped(rows, beta, step):
    """The step halved until the log-likelihood does not fall."""
    before = log_likelihood(rows, beta)
    while log_likelihood(rows, beta + step) < before and mpmath.norm(step) > mpmath.mpf(2) ** -PRECISION_BITS:
        step = step / 2
    return step


def fitted(name, rows) -> dict:
    beta = mpmath.matrix([0, 0])
    for _ in range(NEWTON_STEPS):
        step = damped(rows, beta, mpmath.lu_solve(fisher(rows, beta), score(rows, beta)))
        beta += step
        if mpmath.norm(step) < mpmath.mpf(2) ** (-PRECISION_BITS // 2):
            break
    scale = max(abs(exact(y)) for y, _, _ in rows)
    assert mpmath.norm(score(rows, beta)) < scale * mpmath.mpf(2) ** (-PRECISION_BITS // 2), name
    covariance = fisher(rows, beta) ** -1
    return {
        "name": name,
        "rows": rows,
        "coefficients": [float(beta[0]), float(beta[1])],
        "errors": [float(mpmath.sqrt(covariance[0, 0])), float(mpmath.sqrt(covariance[1, 1]))],
    }


def main() -> None:
    mpmath.mp.prec = PRECISION_BITS
    tables = [fitted(name, rows) for name, rows in TABLES]
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "tables": tables}, indent=2) + "\n")


if __name__ == "__main__":
    main()
