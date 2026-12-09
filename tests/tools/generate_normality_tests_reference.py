# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference p values for FRIEDMAN.TEST, JARQUEBERA.TEST and ANDERSON.TEST, from scipy.stats itself:
friedmanchisquare (three or more related samples, ties within blocks included), jarque_bera, and
anderson with method="interpolate" for "norm" and "expon" (the p value read off the table of
critical values, so between 0.01 and 0.15; samples near and away from each distribution, so the
interpolation and both clipped ends are reached).

Writes tests/engine/fixtures/normality-tests-reference.json, which
tests/engine/test_normalityTests.ts compares the engine against.
Regenerate with:  uv run tests/tools/generate_normality_tests_reference.py
"""

import json
import math
import random
from pathlib import Path

import numpy as np
from scipy import stats


def sample(rng, kind, n):
    if kind == "normal":
        return [round(rng.gauss(10, 3), 3) for _ in range(n)]
    if kind == "exponential":
        return [round(rng.expovariate(0.5), 3) for _ in range(n)]
    if kind == "uniform":
        return [round(rng.uniform(0, 10), 3) for _ in range(n)]
    if kind == "lognormal":
        return [round(rng.lognormvariate(0, 0.8), 3) for _ in range(n)]
    return [rng.randint(0, 5) for _ in range(n)]  # whole numbers, many ties


def friedman_cases(rng):
    cases = []
    for _ in range(20):
        n, k = rng.randint(2, 25), rng.randint(3, 6)
        whole = rng.random() < 0.4
        shift = [rng.uniform(0, 2) for _ in range(k)]
        samples = [[(rng.randint(0, 4) if whole else round(rng.gauss(shift[j], 1), 2)) for _ in range(n)] for j in range(k)]
        result = stats.friedmanchisquare(*[np.array(s, dtype=float) for s in samples])
        if not math.isfinite(result.pvalue):
            continue
        cases.append({"fn": "FRIEDMAN.TEST", "samples": samples, "expected": float(result.pvalue)})
    return cases


def jarque_bera_cases(rng):
    cases = []
    for kind in ["normal", "exponential", "uniform", "lognormal", "whole"]:
        for n in [2, 5, 20, 80, 400]:
            values = sample(rng, kind, n)
            if len(set(values)) < 2:
                continue
            cases.append({"fn": "JARQUEBERA.TEST", "values": values, "expected": float(stats.jarque_bera(values).pvalue)})
    return cases


def anderson_case(values, dist):
    result = stats.anderson(np.array(values, dtype=float), dist=dist, method="interpolate")
    # A 0 under "expon" has a log CDF of -inf, so the statistic is infinite (written as null).
    statistic = float(result.statistic) if math.isfinite(result.statistic) else None
    return {"fn": "ANDERSON.TEST", "values": values, "dist": dist, "statistic": statistic, "expected": float(result.pvalue)}


def anderson_cases(rng):
    cases = []
    for dist in ["norm", "expon"]:
        for kind in ["normal", "exponential", "uniform", "lognormal", "whole"]:
            for n in [3, 8, 25, 60, 200]:
                values = sample(rng, kind, n)
                if len(set(values)) < 2 or (dist == "expon" and min(values) < 0):
                    continue
                cases.append(anderson_case(values, dist))
        # Samples drawn until a dozen land between the table's ends, where the p value is interpolated.
        interior = 0
        while interior < 12:
            values = sample(rng, rng.choice(["normal", "exponential", "uniform", "lognormal"]), rng.randint(5, 60))
            if dist == "expon" and min(values) < 0:
                continue
            case = anderson_case(values, dist)
            if 0.01 < case["expected"] < 0.15:
                cases.append(case)
                interior += 1
    return cases


def main():
    rng = random.Random(1241)
    cases = friedman_cases(rng) + jarque_bera_cases(rng) + anderson_cases(rng)
    path = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "normality-tests-reference.json"
    path.write_text(json.dumps(cases, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {path}")


if __name__ == "__main__":
    main()
