# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for a binomial GLM under the share links (logit, probit, cloglog) whose shares lie near 1 or 0.

Writes tests/engine/fixtures/glm-binomial-share-reference.json, which tests/engine/test_glmBinomialShareTail.ts compares
GLM's coefficients and standard errors against. Each case's maximum solves the score equations
Σ T·(s/T − μ)·μ′(η)/(μ(1 − μ))·x = 0, with s/T formed from the integer counts, by Fisher scoring and then Newton's
method at enough digits that 1 − μ keeps all of its own. Its standard errors are the square roots of the inverse
Fisher information Σ T·μ′(η)²/(μ(1 − μ))·x·xᵀ there.
Regenerate with:  uv run tests/tools/generate_glm_binomial_share_reference.py, then
                  npx prettier --write tests/engine/fixtures/glm-binomial-share-reference.json
"""

import json
from pathlib import Path

import mpmath

PRECISION_BITS = 400
SCORING_STEPS = 2000
NEWTON_STEPS = 60
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "glm-binomial-share-reference.json"
LINK_NAMES = ["logit", "probit", "cloglog"]
BIG = 10**15
# Trials of a few rows that differ, none a power of two.
UNEQUAL = [10**15, 3 * 10**14, 7 * 10**15]
# Rows as (successes, x, trials), each fitted with a constant column.
CASES = [
    # #794's rows: a few failures among 1e15 trials.
    ("fewFailures", [(BIG - 1, 0, BIG), (BIG - 2, 1, BIG), (BIG - 5, 2, BIG)]),
    # Their complements: a few successes among 1e15 trials.
    ("fewSuccesses", [(1, 0, BIG), (2, 1, BIG), (5, 2, BIG)]),
    # An interior row far below rows a few failures short, with a row of all successes between them.
    ("mixed", [(5, 0, 10), (BIG - 40, 10, BIG), (10, 10.125, 10), (BIG - 4, 10.25, BIG)]),
    ("unequalTrials", [(UNEQUAL[0] - 1, 0, UNEQUAL[0]), (UNEQUAL[1] - 7, 1, UNEQUAL[1]), (UNEQUAL[2] - 2, 2, UNEQUAL[2])]),
]
# Repeated design rows, a group just short of all successes beside a group at a fifth and four fifths, under one link.
GROUP_CASES = [
    ("upperTailGroup", "logit", [(10**6, 0, 10**6), (10**6 - 1, 0, 10**6), (4, 1, 20), (16, 1, 20)]),
    ("upperTailGroup", "probit", [(5 * 10**8, 0, 5 * 10**8), (5 * 10**8 - 3, 0, 5 * 10**8), (4, 1, 20), (16, 1, 20)]),
]


def mean_of(link, eta):
    if link == "logit":
        return 1 / (1 + mpmath.exp(-eta))
    if link == "probit":
        return mpmath.ncdf(eta)
    return 1 - mpmath.exp(-mpmath.exp(eta))


def slope_of(link, eta):
    """dμ/dη."""
    if link == "logit":
        m = mean_of(link, eta)
        return m * (1 - m)
    if link == "probit":
        return mpmath.npdf(eta)
    return mpmath.exp(eta - mpmath.exp(eta))


def terms(link, rows, beta):
    """Each row's design row, trials, dμ/dη over μ(1 − μ), and residual s/T − μ."""
    out = []
    for successes, x, trials in rows:
        design = [mpmath.mpf(1), mpmath.mpf(x)]
        eta = beta[0] + beta[1] * x
        m = mean_of(link, eta)
        out.append((design, mpmath.mpf(trials), slope_of(link, eta), m * (1 - m), mpmath.mpf(successes) / trials - m))
    return out


def score(link, rows, beta) -> mpmath.matrix:
    total = mpmath.matrix(2, 1)
    for design, trials, slope, variance, residual in terms(link, rows, beta):
        for j in range(2):
            total[j] += trials * slope / variance * residual * design[j]
    return total


def fisher(link, rows, beta) -> mpmath.matrix:
    total = mpmath.matrix(2, 2)
    for design, trials, slope, variance, _ in terms(link, rows, beta):
        for j in range(2):
            for k in range(2):
                total[j, k] += trials * slope**2 / variance * design[j] * design[k]
    return total


def link_of(link, mean):
    if link == "logit":
        return mpmath.log(mean / (1 - mean))
    if link == "probit":
        return mpmath.sqrt(2) * mpmath.erfinv(2 * mean - 1)
    return mpmath.log(-mpmath.log(1 - mean))


def start(link, rows):
    """The least-squares line through each row's link of its share moved half a count inward."""
    points = [(mpmath.mpf(x), link_of(link, (mpmath.mpf(successes) + mpmath.mpf(1) / 2) / (trials + 1))) for successes, x, trials in rows]
    system = mpmath.matrix([[1, x] for x, _ in points])
    return mpmath.lu_solve(system.T * system, system.T * mpmath.matrix([eta for _, eta in points]))


def log_likelihood(link, rows, beta):
    """Σ s·log μ + (T − s)·log(1 − μ), −∞ where a mean reaches 0 or 1."""
    total = mpmath.mpf(0)
    for successes, x, trials in rows:
        m = mean_of(link, beta[0] + beta[1] * x)
        if m <= 0 or m >= 1:
            return mpmath.ninf
        total += successes * mpmath.log(m) + (trials - successes) * mpmath.log(1 - m)
    return total


def damped(link, rows, beta, step):
    """The step halved until the log-likelihood does not fall."""
    before = log_likelihood(link, rows, beta)
    while log_likelihood(link, rows, beta + step) < before and mpmath.norm(step) > mpmath.mpf(2) ** -PRECISION_BITS:
        step = step / 2
    return step


def fitted_beta(link, rows):
    beta = start(link, rows)
    for _ in range(SCORING_STEPS):
        step = damped(link, rows, beta, mpmath.lu_solve(fisher(link, rows, beta), score(link, rows, beta)))
        beta += step
        if mpmath.norm(step) < mpmath.mpf(2) ** (-PRECISION_BITS // 2):
            break
    return mpmath.findroot(lambda b0, b1: list(score(link, rows, [b0, b1])), (beta[0], beta[1]), maxsteps=NEWTON_STEPS)


def fitted(link, name, rows) -> dict:
    beta = fitted_beta(link, rows)
    covariance = fisher(link, rows, beta) ** -1
    gradient = mpmath.norm(score(link, rows, beta))
    assert gradient < mpmath.mpf(2) ** (-PRECISION_BITS // 2), (name, link, gradient)
    # A mean that rounds to 1 as a double leaves the doubles' interior, where GLM answers #NUM!.
    assert all(float(mean_of(link, beta[0] + beta[1] * x)) < 1 for _, x, _ in rows), (name, link)
    return {
        "name": name,
        "link": link,
        "rows": [[successes, x, trials] for successes, x, trials in rows],
        "coefficients": [float(beta[0]), float(beta[1])],
        "errors": [float(mpmath.sqrt(covariance[0, 0])), float(mpmath.sqrt(covariance[1, 1]))],
    }


def main() -> None:
    mpmath.mp.prec = PRECISION_BITS
    cases = [fitted(link, name, rows) for name, rows in CASES for link in LINK_NAMES]
    cases += [fitted(link, name, rows) for name, link, rows in GROUP_CASES]
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
