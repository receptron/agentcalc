# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for a binomial GLM under the log link whose means lie near 1.

Writes tests/engine/fixtures/glm-binomial-log-reference.json, which tests/engine/test_glmBinomialLogTail.ts compares
GLM's coefficients, standard errors and summary rows against. Each case's maximum solves the score equations
Σ T(s/T − μ)/(1 − μ)·x = 0 with μ = e^(x·β) (Fisher scoring, then Newton's method) at enough digits that 1 − μ keeps
all of its own; its standard errors are the square roots of the inverse Fisher information Σ T·μ/(1 − μ)·x·xᵀ there.
The deviance, Pearson χ², log-likelihood and Cox–Snell pseudo R² are statsmodels' at that fit.
Regenerate with:  uv run tests/tools/generate_glm_binomial_log_reference.py, then
                  npx prettier --write tests/engine/fixtures/glm-binomial-log-reference.json
"""

import json
from pathlib import Path

import mpmath

PRECISION_BITS = 400
SCORING_STEPS = 400
NEWTON_STEPS = 40
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "glm-binomial-log-reference.json"
BIG = 1e15
HUGE = 2**125
STEP = 2**72
NEAR_ONE = HUGE - 2**115
THIRTY_SECOND = HUGE - 2**120
# Trials fewer than HUGE by a power of two, and the step of μ's on them.
FEWER = 2**100
FEWER_STEP = 2**47
# Trials as large as the doubles allow, beside a group of fewer whose share differs by less than √ of the smallest
# normal double; and the bits that keep their gain beside log-likelihoods of that size.
TOP = 2**1022
FEW = 2**486
TINY_GAP_BITS = 2400
# Trials below the smallest normal double's reach once multiplied by a small mean.
SUBNORMAL_TRIALS = 2.0**-1019
# The unit of trials far below one.
TINY_UNIT = 2.0**-55
# Trials that are not a power of two, so a failure share (T − s)/T rounds where the counts do not.
ODD_HUGE = 5 * 2**123
# Constant-only fits (no constant column, x = 1) as (name, successes, trials): their maximum likelihood mean, the
# weighted mean, falls between two doubles of μ's.
CONSTANT_ONLY_CASES = [
    *[(f"halfway-{steps}", [NEAR_ONE, NEAR_ONE + steps * STEP], [HUGE] * 2) for steps in (1, 2, 3)],
    ("weighted", [NEAR_ONE, 512 * (NEAR_ONE + STEP)], [HUGE, 512 * HUGE]),
    ("three", [NEAR_ONE, NEAR_ONE + STEP, NEAR_ONE + 2 * STEP], [HUGE] * 3),
    ("thirtySecond", [THIRTY_SECOND, THIRTY_SECOND + STEP], [HUGE] * 2),
    ("quarter", [3 * HUGE // 4, 3 * HUGE // 4 + STEP], [HUGE] * 2),
    # A fitted failure share far below one row's and above the other's 0.
    ("farTail", [10**15 - 1000001, 2**22 * 10**15], [10**15, 2**22 * 10**15]),
    # A row without successes beside one well above half.
    ("zeroSuccess", [0, 18], [10, 20]),
    # A mean a half-step of μ's above ½, which rounds to ½ itself.
    ("halfwayHalf", [HUGE // 2, HUGE // 2 + STEP], [HUGE] * 2),
    ("oddTrials", [3 * ODD_HUGE // 4, 3 * ODD_HUGE // 4 + STEP], [ODD_HUGE] * 2),
    # Means near 0, #798's rows.
    ("nearZero", [0, 2], [10**17] * 2),
    # A mean so far below one row's share that the residual rounds to the share itself.
    ("tinyMean", [1, 0], [2, 2**60]),
    # Fractional trials whose fitted counts round below the doubles, with half and all of their successes.
    ("subnormalTrials", [SUBNORMAL_TRIALS / 2, 0, 1], [SUBNORMAL_TRIALS, 2**55, 2**55]),
    ("subnormalTrialsAll", [SUBNORMAL_TRIALS, 0, 1], [SUBNORMAL_TRIALS, 2**55, 2**55]),
    # Two rows of far fewer than one trial, whose log-likelihood is a fraction of an ulp of its Stirling terms; their
    # shares differ, so the deviance is not 0 to the reference's own rounding.
    ("tinyTrials", [253 * TINY_UNIT, 254 * TINY_UNIT], [351 * TINY_UNIT] * 2),
    # Under one trial with nearly all of it failures, then nearly all of it successes: their log-gammas sit at nearly
    # equal arguments.
    ("tinySuccesses", [0.51 * 2.0**-53] * 2, [0.507438] * 2),
    ("tinyFailures", [0.475303 - 2.0**-54] * 2, [0.475303] * 2),
    # Tiny success counts on one trial: a midpoint, and a log-likelihood whose sign the saddle point loses.
    ("tinyCountMidpoint", [2.0**-54, 2.0**-54 + 2.0**-106], [1, 1]),
    ("tinyCountEqual", [2.0**-54] * 2, [1, 1]),
    # Three quarters of a trial with a quarter of successes, then just past a quarter: either side of the smaller
    # count's series reach.
    ("quarterCount", [0.25] * 2, [0.75] * 2),
    ("pastQuarterCount", [0.25 + 2.0**-54] * 2, [0.75] * 2),
]
CASES = [
    # #675's rows: #601's, under the log link.
    {"name": "issue", "successes": [BIG - 1, 3e14, 4e14], "trials": [BIG] * 3, "xs": [0.0, 1.0, 2.0]},
    # The same with x in units ten orders of magnitude smaller: the slope scales, nothing else changes.
    {"name": "scaledX", "successes": [BIG - 1, 3e14, 4e14], "trials": [BIG] * 3, "xs": [0.0, 1e10, 2e10]},
    # Each row twice, merged before IRLS.
    {"name": "repeated", "successes": [BIG - 1, BIG - 1, 3e14, 3e14, 4e14, 4e14], "trials": [BIG] * 6, "xs": [0.0, 0.0, 1.0, 1.0, 2.0, 2.0]},
    # Every mean near 1.
    {"name": "allNearOne", "successes": [BIG - 1, BIG - 2, BIG - 5], "trials": [BIG] * 3, "xs": [0.0, 1.0, 2.0]},
    # Ordinary counts, far from either edge.
    {"name": "ordinary", "successes": [3, 5, 8, 9], "trials": [10, 10, 12, 11], "xs": [0.0, 1.0, 2.0, 3.0]},
    # Two groups each of two rows whose shares are doubles a step of μ's apart, so each group's fitted share falls
    # halfway between two doubles and y − μ loses the residual that q − f keeps.
    {
        "name": "halfwayGroups",
        "successes": [HUGE - 2**115, HUGE - 2**115 + 2**72, HUGE - 2**116, HUGE - 2**116 + 2**72],
        "trials": [HUGE] * 4,
        "xs": [0.0, 0.0, 1.0, 1.0],
    },
    # Two groups of the same two rows: the slope is 0 and every summary is the null model's.
    {
        "name": "mirroredGroups",
        "successes": [THIRTY_SECOND, THIRTY_SECOND + 2**72, THIRTY_SECOND + 2**72, THIRTY_SECOND],
        "trials": [HUGE] * 4,
        "xs": [0.0, 0.0, 1.0, 1.0],
    },
    # Three groups of the same two rows beside a constant: more groups than coefficients, the slope 0 and every
    # summary the null model's.
    {
        "name": "sharedGroups",
        "successes": [31 * HUGE // 32, 31 * HUGE // 32 + STEP] * 3,
        "trials": [HUGE] * 6,
        "xs": [-1.0, -1.0, 0.0, 0.0, 1.0, 1.0],
    },
    {
        "name": "sharedGroupsQuarter",
        "successes": [3 * HUGE // 4, 3 * HUGE // 4 + STEP] * 3,
        "trials": [HUGE] * 6,
        "xs": [-1.0, -1.0, 0.0, 0.0, 1.0, 1.0],
    },
    # Three groups whose shares differ but whose slope score vanishes at the pooled share: the slope is 0.
    {
        "name": "symmetricGroups",
        "successes": [3 * HUGE // 4, 3 * HUGE // 4 + 2 * STEP, 3 * HUGE // 4],
        "trials": [HUGE] * 3,
        "xs": [-1.0, 0.0, 1.0],
    },
    {
        "name": "symmetricGroupsNearOne",
        "successes": [31 * HUGE // 32, 31 * HUGE // 32 + STEP, 31 * HUGE // 32],
        "trials": [HUGE] * 3,
        "xs": [-1.0, 0.0, 1.0],
    },
    # Two saturated groups whose shares differ by a step of μ's: a likelihood gain far below an ulp of either
    # log-likelihood, and a pseudo R² of 1.
    {
        "name": "nearGroups",
        "successes": [HUGE // 8, 3 * HUGE // 8, HUGE // 8, 3 * HUGE // 8 + STEP],
        "trials": [HUGE] * 4,
        "xs": [0.0, 0.0, 1.0, 1.0],
    },
    # The same shares on fewer trials, whose gain gives a fractional pseudo R².
    {
        "name": "nearGroupsFewer",
        "successes": [FEWER // 8, 3 * FEWER // 8, FEWER // 8, 3 * FEWER // 8 + FEWER_STEP],
        "trials": [FEWER] * 4,
        "xs": [0.0, 0.0, 1.0, 1.0],
    },
    # Two saturated groups whose shares differ by less than √ of the smallest normal double, on trials so many that
    # their gain is still a fraction of an ulp of 1.
    {
        "name": "tinyGap",
        "successes": [TOP // 2, TOP // 2, FEW],
        "trials": [TOP, TOP, FEW],
        "xs": [0.0, 1.0, 1.0],
    },
]
# Cases whose gain needs more than PRECISION_BITS beside their log-likelihoods.
PRECISION_BY_NAME = {"tinyGap": TINY_GAP_BITS}


def means_at(design, beta):
    return [mpmath.exp(row[0] * beta[0] + row[1] * beta[1]) for row in design]


def matrix_of(design, weights) -> mpmath.matrix:
    return mpmath.matrix([[sum(w * row[j] * row[k] for w, row in zip(weights, design)) for k in (0, 1)] for j in (0, 1)])


def score(design, means, counts, trials) -> mpmath.matrix:
    terms = [(s - n * m) / (1 - m) for s, n, m in zip(counts, trials, means)]
    return mpmath.matrix([sum(term * row[k] for term, row in zip(terms, design)) for k in (0, 1)])


def fisher(design, means, trials) -> mpmath.matrix:
    return matrix_of(design, [n * m / (1 - m) for n, m in zip(trials, means)])


def observed(design, means, counts, trials) -> mpmath.matrix:
    """Minus the score's derivative: Σ (T − s)·μ/(1 − μ)²·x·xᵀ."""
    return matrix_of(design, [(n - s) * m / (1 - m) ** 2 for s, n, m in zip(counts, trials, means)])


def start(design, counts, trials):
    """Least squares of ln(share) on x, lowered until every mean is below 1."""
    logs = [mpmath.log(s / n) for s, n in zip(counts, trials)]
    normal = matrix_of(design, [1] * len(design))
    right = mpmath.matrix([sum(value * row[k] for value, row in zip(logs, design)) for k in (0, 1)])
    beta = mpmath.lu_solve(normal, right)
    while max(means_at(design, beta)) >= 1:
        beta[0] -= mpmath.mpf(1) / 1000
    return beta


def inside_step(design, beta, step):
    """The step halved until every mean stays below 1."""
    while max(means_at(design, beta + step)) >= 1:
        step = step / 2
    return beta + step


def fitted_beta(design, counts, trials):
    beta = start(design, counts, trials)
    for k in range(SCORING_STEPS + NEWTON_STEPS):
        means = means_at(design, beta)
        curvature = fisher(design, means, trials) if k < SCORING_STEPS else observed(design, means, counts, trials)
        beta = inside_step(design, beta, mpmath.lu_solve(curvature, score(design, means, counts, trials)))
    return beta


def half_deviance(x, m):
    return m if x == 0 else x * mpmath.log(x / m) + m - x


def log_term(s, n, p):
    return mpmath.loggamma(n + 1) - mpmath.loggamma(s + 1) - mpmath.loggamma(n - s + 1) + s * mpmath.log(p) + (n - s) * mpmath.log(1 - p)


def summary(counts, trials, means):
    deviance = 2 * sum(half_deviance(s, n * m) + half_deviance(n - s, n * (1 - m)) for s, n, m in zip(counts, trials, means))
    pearson = sum((s - n * m) ** 2 / (n * m * (1 - m)) for s, n, m in zip(counts, trials, means))
    log_likelihood = sum(log_term(s, n, m) for s, n, m in zip(counts, trials, means))
    average = sum(counts) / sum(trials)
    null = sum(log_term(s, n, average) for s, n in zip(counts, trials))
    pseudo = -mpmath.expm1(2 * (null - log_likelihood) / len(counts))
    return {"logLikelihood": float(log_likelihood), "deviance": float(deviance), "pearson": float(pearson), "pseudoR2": float(pseudo)}


def fitted(case) -> dict:
    with mpmath.workprec(PRECISION_BY_NAME.get(case["name"], PRECISION_BITS)):
        return fitted_at_precision(case)


def fitted_at_precision(case) -> dict:
    counts = [mpmath.mpf(value) for value in case["successes"]]
    trials = [mpmath.mpf(value) for value in case["trials"]]
    design = [[mpmath.mpf(1), mpmath.mpf(x)] for x in case["xs"]]
    beta = fitted_beta(design, counts, trials)
    means = means_at(design, beta)
    covariance = fisher(design, means, trials) ** -1
    return {
        **case,
        "coefficients": [float(beta[k]) for k in (0, 1)],
        "standardErrors": [float(mpmath.sqrt(covariance[k, k])) for k in (0, 1)],
        **summary(counts, trials, means),
    }


def constant_only(name, successes, totals) -> dict:
    """A constant-only fit (no constant column, x = 1): its mean is Σs/ΣT exactly, and the null model's too."""
    counts = [mpmath.mpf(value) for value in successes]
    trials = [mpmath.mpf(value) for value in totals]
    mean = sum(counts) / sum(trials)
    information = sum(n * mean / (1 - mean) for n in trials)
    return {
        "name": name,
        "successes": successes,
        "trials": totals,
        "coefficients": [float(mpmath.log(mean))],
        "standardErrors": [float(1 / mpmath.sqrt(information))],
        **summary(counts, trials, [mean] * len(counts)),
    }


def main() -> None:
    mpmath.mp.prec = PRECISION_BITS
    cases = [fitted(case) for case in CASES]
    constants = [constant_only(*case) for case in CONSTANT_ONLY_CASES]
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases, "constantOnly": constants}, indent=2) + "\n")


if __name__ == "__main__":
    main()
