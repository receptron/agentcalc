# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference answers for PERMUTATION.TEST from scipy.stats.permutation_test (two independent samples).

Exact cases: samples of 2 to 9 values (scipy needs two) whose splits number at most MAX_RESAMPLES, so scipy's exact test
(n_resamples=np.inf) and the engine's (resamples = MAX_RESAMPLES) enumerate the same splits. Values are
whole numbers with ties, or decimals. Each case gives the statistic and the p value for every alternative,
for the difference of means (PERMUTATION.TEST's default) and for the LAMBDA statistics in STATISTICS.

Random cases: samples of 15 to 40 values, too many splits to enumerate. The engine draws its own splits
from its seed, so its p value is compared statistically: scipy's p over RANDOM_REFERENCE_RESAMPLES random
splits is the reference, and the engine's over its 9999 must fall within a few standard errors of it.

Writes tests/engine/fixtures/permutation-reference.json, which tests/engine/test_permutationTest.ts reads.
Regenerate with:  uv run tests/tools/generate_permutation_reference.py && yarn format
"""

import json
import math
import random
from pathlib import Path

import numpy as np
import scipy.stats as st

SEED = 1492
EXACT_CASES = 40
RANDOM_CASES = 12
MAX_RESAMPLES = 50000
RANDOM_REFERENCE_RESAMPLES = 200000
ALTERNATIVES = ["two-sided", "less", "greater"]
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "permutation-reference.json"

# The LAMBDA the engine is given, and the same statistic in numpy.
STATISTICS = {
    "mean": (None, lambda a, b: np.mean(a) - np.mean(b)),
    "median": ("LAMBDA(a,b,MEDIAN(a)-MEDIAN(b))", lambda a, b: np.median(a) - np.median(b)),
    "spread": ("LAMBDA(a,b,MAX(a)-MIN(b))", lambda a, b: np.max(a) - np.min(b)),
}


def sample(rng, size):
    whole = rng.random() < 0.5
    return [rng.randint(-5, 5) if whole else round(rng.uniform(-50, 50), 3) for _ in range(size)]


def test(x, y, statistic, alternative, n_resamples, rng=None):
    result = st.permutation_test((x, y), statistic, vectorized=False, n_resamples=n_resamples, alternative=alternative, rng=rng)
    return float(result.statistic), float(result.pvalue)


def exact_case(rng):
    while True:
        nx, ny = rng.randint(2, 9), rng.randint(2, 9)
        if math.comb(nx + ny, nx) <= MAX_RESAMPLES:
            break
    x, y = sample(rng, nx), sample(rng, ny)
    answers = {}
    for name, (_, statistic) in STATISTICS.items():
        answers[name] = {alternative: test(x, y, statistic, alternative, np.inf) for alternative in ALTERNATIVES}
    return {"x": x, "y": y, "answers": answers}


def random_case(rng):
    x, y = sample(rng, rng.randint(15, 40)), sample(rng, rng.randint(15, 40))
    shift = rng.choice([0, 0.5, 2])
    y = [value + shift for value in y]
    alternative = rng.choice(ALTERNATIVES)
    name = rng.choice(list(STATISTICS))
    statistic, pvalue = test(x, y, STATISTICS[name][1], alternative, RANDOM_REFERENCE_RESAMPLES, np.random.default_rng(rng.randint(0, 2**32 - 1)))
    return {"x": x, "y": y, "statistic": name, "alternative": alternative, "observed": statistic, "pvalue": pvalue}


def main():
    rng = random.Random(SEED)
    fixture = {
        "source": "scipy 1.18.1 permutation_test; tests/tools/generate_permutation_reference.py",
        "lambdas": {name: text for name, (text, _) in STATISTICS.items()},
        "cases": [exact_case(rng) for _ in range(EXACT_CASES)],
        "random": [random_case(rng) for _ in range(RANDOM_CASES)],
    }
    OUT.write_text(json.dumps(fixture))


if __name__ == "__main__":
    main()
