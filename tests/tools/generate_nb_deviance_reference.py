# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for the negative binomial's half unit deviance, y·ln(y/μ) − (y + 1/α)·ln((1 + αy)/(1 + αμ)).

Writes tests/engine/fixtures/nb-deviance-reference.json, which tests/engine/test_nbDeviance.ts compares
negativeBinomialHalfDeviance against, and nb-deviance-fit-reference.json, which it compares GLM's deviance and log-likelihood against. Each case's y, μ and α are doubles and its answer is taken at enough digits
that the logarithms' cancellation does not reach it: means near their counts, means far from them, counts near 0 and
near the largest doubles, and α from tiny to huge, on a grid, at edge triples and at seeded log-uniform triples;
answers outside the normal doubles are left out. It also fits
counts near 1e14 (log link, α = 1) to their score equations at that precision and records the fit's deviance and
log-likelihood.
Regenerate with:  uv run tests/tools/generate_nb_deviance_reference.py
"""

import json
import random
from pathlib import Path

import mpmath

PRECISION_BITS = 4000
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
COUNTS = [0.0, 1e-20, 0.3, 1.0, 2.0, 7.0, 1e3, 1e8, 1e14, 1.2e17, 1e22, 1e200, 1e300]
MEAN_SHARES = [1e-300, 1e-200, 5e-20, 1e-6, 0.5, 0.999, 1.0 - 1e-12, 1.0, 1.0 + 1e-12, 1.0001, 3.0, 1e8, 1e18, 1e40]
ZERO_COUNT_MEANS = [1e-20, 2.0, 1e18]
ALPHAS = [1e-300, 1e-200, 1e-12, 1e-8, 0.5, 1.0, 4.0, 1e6, 1e100, 1e308]
# Triples whose products with α, ratios or logarithms leave the normal doubles on the way to a normal answer.
EDGE_CASES = [
    (1.0, 5e-20, 1.0),
    (1e-20, 1.0, 1.0),
    (1.0, 1e18, 1.0),
    (1e200, 1.0, 1e-200),
    (1e300, 2e300, 1e8),
    (0.0, 1e200, 1e123),
    (1.7e308, 5.1e307, 1e-309),
    (1e-252, 1.3e71, 1.5e246),
    (2e-308, 6.8e-308, 1.0),
]
# Log-uniform triples across the doubles, from a fixed seed; a share of the means lie within a few digits of y.
RANDOM_SEED = 623
RANDOM_CASES = 3000
LOG_RANGE = (-320.0, 308.2)
NEAR_MEAN_SHARE = 0.4
NEAR_MEAN_DIGITS = 15
SMALLEST_NORMAL = 2.0**-1022
LARGEST = 1.7976931348623157e308
LARGE_COUNTS = [1e14, 2e14, 1e14, 3e14, 4e14, 5e14]
SCORING_STEPS = 60


def half_deviance(y: float, mean: float, alpha: float) -> mpmath.mpf:
    y, mean, alpha = mpmath.mpf(y), mpmath.mpf(mean), mpmath.mpf(alpha)
    if y == 0:
        return mpmath.log1p(alpha * mean) / alpha
    return y * mpmath.log(y / mean) - (y + 1 / alpha) * mpmath.log((1 + alpha * y) / (1 + alpha * mean))


def case(y: float, mean: float, alpha: float) -> dict | None:
    answer = half_deviance(y, mean, alpha)
    if not 0 < mean <= LARGEST or not SMALLEST_NORMAL <= abs(answer) <= LARGEST:
        return None
    return {"y": y, "mean": mean, "alpha": alpha, "halfDeviance": float(answer)}


def random_triples() -> list[tuple[float, float, float]]:
    rng = random.Random(RANDOM_SEED)
    log_uniform = lambda: 10 ** rng.uniform(*LOG_RANGE)
    triples = []
    for _ in range(RANDOM_CASES):
        y = log_uniform()
        near = rng.random() < NEAR_MEAN_SHARE
        mean = y * (1 + (rng.random() - 0.5) * 10 ** -rng.uniform(0, NEAR_MEAN_DIGITS)) if near else log_uniform()
        triples.append((y, mean, log_uniform()))
    return triples


def means_for(y: float) -> list[float]:
    return ZERO_COUNT_MEANS if y == 0 else [y * share for share in MEAN_SHARES]


def large_count_fit_means() -> list:
    """The counts' means at the log-link fit with α = 1, by Fisher scoring on the score equations."""
    xs = [mpmath.mpf(row + 1) for row in range(len(LARGE_COUNTS))]
    ys = [mpmath.mpf(y) for y in LARGE_COUNTS]
    beta = mpmath.matrix([mpmath.log(sum(ys) / len(ys)), 0])
    for _ in range(SCORING_STEPS):
        means = [mpmath.exp(beta[0] + beta[1] * x) for x in xs]
        weights = [m / (1 + m) for m in means]
        score = mpmath.matrix([sum((y - m) / (1 + m) * x**k for y, m, x in zip(ys, means, xs)) for k in (0, 1)])
        info = mpmath.matrix(2, 2)
        for j in (0, 1):
            for k in (0, 1):
                info[j, k] = sum(w * x ** (j + k) for w, x in zip(weights, xs))
        beta += mpmath.lu_solve(info, score)
    return [mpmath.exp(beta[0] + beta[1] * x) for x in xs]


def log_term(y, mean) -> mpmath.mpf:
    """The negative binomial's log-likelihood term at α = 1, where its ln Γ terms cancel exactly: y ln(μ/(1 + μ)) − ln(1 + μ)."""
    return y * mpmath.log(mean / (1 + mean)) - mpmath.log1p(mean)


def large_count_fit() -> dict:
    ys = [mpmath.mpf(y) for y in LARGE_COUNTS]
    means = large_count_fit_means()
    deviance = 2 * sum(half_deviance(y, m, 1.0) for y, m in zip(ys, means))
    return {"counts": LARGE_COUNTS, "deviance": float(deviance), "logLikelihood": float(sum(log_term(y, m) for y, m in zip(ys, means)))}


def main() -> None:
    mpmath.mp.prec = PRECISION_BITS
    grid = [(y, mean, alpha) for alpha in ALPHAS for y in COUNTS for mean in means_for(y)]
    cases = [case(y, mean, alpha) for y, mean, alpha in grid + EDGE_CASES + random_triples()]
    write("nb-deviance-reference.json", [entry for entry in cases if entry is not None])
    write("nb-deviance-fit-reference.json", [large_count_fit()])


def write(name: str, cases: list[dict]) -> None:
    (FIXTURES / name).write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
