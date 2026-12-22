# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.2.6", "scipy==1.18.1", "pymannkendall==1.4.3", "statsmodels==0.15.0"]
# ///
"""Reference answers for MANNKENDALL.TEST and JONCKHEERE.TEST.

MANNKENDALL.TEST: pymannkendall's original_test, hamed_rao_modification_test, yue_wang_modification_test and
seasonal_test(period) at an alpha, over series drawn from a fixed seed: trends with noise, autocorrelated (AR(1))
series, whole numbers with ties, missing points (NaN, a blank cell to the engine) and seasonal patterns. Each answer
is trend, h, p, z, Tau, s, var_s, slope, intercept; a non-finite number is written null, and a test that divides
by zero is null as a whole (the engine's #DIV/0! for either).
JONCKHEERE.TEST: statsmodels' jonckheere_terpstra(samples, alternative) over groups labelled 1..k (the engine
orders labels as SORT does), with ties within and across groups.

Writes tests/engine/fixtures/trend-tests-reference.json, which tests/engine/test_trendTestsReference.ts compares the
engine against. Regenerate with:
    uv run tests/tools/generate_trend_tests_reference.py && yarn format
"""

import json
import math
import random
from pathlib import Path

import numpy as np
import pymannkendall as mk
from statsmodels.stats.nonparametric import jonckheere_terpstra

SEED = 20261224
MK_CASES = 160
JT_CASES = 100
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "trend-tests-reference.json"
SHAPES = ["trend", "flat", "ar1", "ties", "missing", "seasonal"]
ALPHAS = [0.05, 0.05, 0.1, 0.01]
PERIODS = [4, 7, 12]
TESTS = {"original": mk.original_test, "hamed_rao": mk.hamed_rao_modification_test, "yue_wang": mk.yue_wang_modification_test}


def finite_or_none(value):
    value = float(value)
    return value if math.isfinite(value) else None


def drawn_series(rng, shape):
    n = rng.choice([3, 4, rng.randint(5, 20), rng.randint(20, 120)])
    slope = rng.choice([0.0, rng.uniform(-0.5, 0.5)])
    level, noise = [], 0.0
    for t in range(n):
        noise = 0.7 * noise + rng.gauss(0, 1) if shape == "ar1" else rng.gauss(0, 1)
        season = 3 * math.sin(2 * math.pi * t / 12) if shape == "seasonal" else 0
        level.append(10 + slope * t + season + noise)
    if shape == "ties":
        level = [float(round(v)) for v in level]
    if shape == "flat":
        level = [5.0] * n
    if shape == "missing":
        for at in rng.sample(range(n), max(1, n // 6)):
            level[at] = float("nan")
    return level


def mk_answer(run):
    try:
        result = run()
    except ZeroDivisionError:
        return None
    return [result.trend, bool(result.h), *[finite_or_none(v) for v in (result.p, result.z, result.Tau, result.s, result.var_s, result.slope, result.intercept)]]


def mk_case(rng):
    return mk_case_of(rng.choice(SHAPES), rng)


def mk_case_of(shape, rng, values=None, alpha=None, period=None):
    values = drawn_series(rng, shape) if values is None else values
    alpha = rng.choice(ALPHAS) if alpha is None else alpha
    period = rng.choice(PERIODS) if period is None else period
    x = np.array(values)
    answers = {name: mk_answer(lambda test=test: test(x, alpha=alpha)) for name, test in TESTS.items()}
    answers["seasonal"] = mk_answer(lambda: mk.seasonal_test(x, period=period, alpha=alpha))
    return {"kind": "mk", "shape": shape, "values": [finite_or_none(v) for v in values], "alpha": alpha, "period": period, "answers": answers}


def jt_case(rng):
    k = rng.randint(2, 5)
    tied = rng.random() < 0.4
    samples = []
    for g in range(k):
        size = rng.randint(1, 12)
        shift = rng.uniform(0, 1) * g
        samples.append([float(round(rng.gauss(shift, 1))) if tied else rng.gauss(shift, 1) for _ in range(size)])
    return jt_case_of(samples)


def jt_case_of(samples):
    answers = {}
    for alternative in ("larger", "smaller", "two-sided"):
        try:
            r = jonckheere_terpstra(samples, alternative=alternative)
            answers[alternative] = [finite_or_none(v) for v in (r.statistic, r.pvalue, r.zstat, r.mean_null, r.var_null, r.tau)]
        except ValueError:
            answers[alternative] = None
    return {"kind": "jt", "samples": samples, "answers": answers}


def main():
    rng = random.Random(SEED)
    cases = [mk_case(rng) for _ in range(MK_CASES)] + [jt_case(rng) for _ in range(JT_CASES)]
    # Fixed edges: medians of values near the largest double, an alternating series at an alpha so small that
    # 1 - alpha/2 rounds to 1, two single-value groups, a decimal constant whose mean numpy sums pairwise, a line at
    # that alpha, and values that all tie across a 1-3 split of groups.
    cases += [
        mk_case_of("fixed", rng, values=[-1e308, 1e308, 0.0], alpha=0.05, period=1),
        mk_case_of("fixed", rng, values=[1e308, 1e308], alpha=0.05, period=1),
        mk_case_of("fixed", rng, values=[0.0, 1e308], alpha=0.05, period=1),
        mk_case_of("fixed", rng, values=[1e308, 1e308, 1e308], alpha=0.05, period=1),
        mk_case_of("fixed", rng, values=[float(t % 2) for t in range(100)], alpha=1e-20, period=2),
        jt_case_of([[1.0], [2.0]]),
        mk_case_of("fixed", rng, values=[0.1] * 8, alpha=0.05, period=4),
        mk_case_of("fixed", rng, values=[float(v) for v in range(1, 101)], alpha=1e-20, period=4),
        jt_case_of([[1.0], [1.0, 1.0, 1.0]]),
    ]
    OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
