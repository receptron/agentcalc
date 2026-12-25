# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for the negative binomial's half unit deviance, y·ln(y/μ) − (y + 1/α)·ln((1 + αy)/(1 + αμ)).

Writes tests/engine/fixtures/nb-deviance-reference.json, which tests/engine/test_nbDeviance.ts compares
negativeBinomialHalfDeviance against, and nb-deviance-fit-reference.json, which it compares GLM's deviance against. Each case's y, μ and α are doubles and its answer is taken at enough digits
that the logarithms' cancellation does not reach it: means near their counts, means far from them, counts near 0 and
near the largest doubles, and α from tiny to huge; answers below the normal doubles are left out. It also fits
counts near 1e14 (log link, α = 1) to their score equations at that precision and records the fit's deviance.
Regenerate with:  uv run tests/tools/generate_nb_deviance_reference.py
"""

import json
from pathlib import Path

import mpmath

PRECISION_BITS = 4000
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
COUNTS = [0.0, 1e-20, 0.3, 1.0, 2.0, 7.0, 1e3, 1e8, 1e14, 1.2e17, 1e22, 1e200, 1e300]
MEAN_SHARES = [1e-300, 1e-200, 5e-20, 1e-6, 0.5, 0.999, 1.0 - 1e-12, 1.0, 1.0 + 1e-12, 1.0001, 3.0, 1e8, 1e18, 1e40]
ZERO_COUNT_MEANS = [1e-20, 2.0, 1e18]
ALPHAS = [1e-300, 1e-200, 1e-12, 1e-8, 0.5, 1.0, 4.0, 1e6, 1e100, 1e308]
SMALLEST_NORMAL = 2.0**-1022
LARGE_COUNTS = [1e14, 2e14, 1e14, 3e14, 4e14, 5e14]
NEWTON_STEPS = 60


def half_deviance(y: float, mean: float, alpha: float) -> mpmath.mpf:
    y, mean, alpha = mpmath.mpf(y), mpmath.mpf(mean), mpmath.mpf(alpha)
    if y == 0:
        return mpmath.log1p(alpha * mean) / alpha
    return y * mpmath.log(y / mean) - (y + 1 / alpha) * mpmath.log((1 + alpha * y) / (1 + alpha * mean))


def case(y: float, mean: float, alpha: float) -> dict | None:
    answer = half_deviance(y, mean, alpha)
    if not 0 < mean < 1.7e308 or abs(answer) < SMALLEST_NORMAL:
        return None
    return {"y": y, "mean": mean, "alpha": alpha, "halfDeviance": float(answer)}


def means_for(y: float) -> list[float]:
    return ZERO_COUNT_MEANS if y == 0 else [y * share for share in MEAN_SHARES]


def large_count_fit_deviance() -> float:
    """The counts' deviance at the log-link fit with α = 1, by Newton's method on the score equations."""
    xs = [mpmath.mpf(row + 1) for row in range(len(LARGE_COUNTS))]
    ys = [mpmath.mpf(y) for y in LARGE_COUNTS]
    beta = mpmath.matrix([mpmath.log(sum(ys) / len(ys)), 0])
    for _ in range(NEWTON_STEPS):
        means = [mpmath.exp(beta[0] + beta[1] * x) for x in xs]
        weights = [m / (1 + m) for m in means]
        score = mpmath.matrix([sum((y - m) / (1 + m) * x**k for y, m, x in zip(ys, means, xs)) for k in (0, 1)])
        info = mpmath.matrix(2, 2)
        for j in (0, 1):
            for k in (0, 1):
                info[j, k] = sum(w * x ** (j + k) for w, x in zip(weights, xs))
        beta += mpmath.lu_solve(info, score)
    means = [mpmath.exp(beta[0] + beta[1] * x) for x in xs]
    return float(2 * sum(half_deviance(y, m, 1.0) for y, m in zip(ys, means)))


def main() -> None:
    mpmath.mp.prec = PRECISION_BITS
    cases = [case(y, mean, alpha) for alpha in ALPHAS for y in COUNTS for mean in means_for(y)]
    write("nb-deviance-reference.json", [entry for entry in cases if entry is not None])
    write("nb-deviance-fit-reference.json", [{"counts": LARGE_COUNTS, "deviance": large_count_fit_deviance()}])


def write(name: str, cases: list[dict]) -> None:
    (FIXTURES / name).write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
