# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference answers for QUANTILE and RANKS' pct, from numpy and pandas themselves.

QUANTILE: numpy.quantile(<the numbers>, q, method=...) for every method, over columns drawn from a fixed
seed with blanks (left out, as PERCENTILE leaves them out), ties and wide scales, at q of 0, 1, random
and on the methods' breakpoints (k/n, k/(n-1), and halfway between each). Each q is kept as a numerator and a
denominator, so the test can write it as a division the engine computes to the same double (a literal
is read to 15 digits, as Excel reads it, which moves a breakpoint off itself). No numbers is "#NUM!".
RANKS: pandas Series.rank(method, ascending, pct=True), and per group SeriesGroupBy.rank(...), with
blanks (NaN, kept as NaN) as "#N/A".

Writes tests/engine/fixtures/quantile-reference.json, which tests/engine/test_quantileReference.ts
compares the engine against at a relative error of 1e-9.
Regenerate with:  uv run tests/tools/generate_quantile_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
import random
from pathlib import Path

import numpy as np
import pandas as pd

SEED = 20261211
QUANTILE_CASES = 60
RANK_CASES = 120
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "quantile-reference.json"
METHODS = [
    "linear",
    "lower",
    "higher",
    "midpoint",
    "nearest",
    "inverted_cdf",
    "averaged_inverted_cdf",
    "closest_observation",
    "interpolated_inverted_cdf",
    "hazen",
    "weibull",
    "median_unbiased",
    "normal_unbiased",
]
RANK_METHODS = ["average", "min", "max", "first", "dense"]
SCALES = [1, 1, 1, 1e-6, 1e8]


def drawn_values(rng):
    length = rng.randint(1, 15)
    scale = rng.choice(SCALES)
    pool = [rng.randint(-5, 5) * scale for _ in range(rng.randint(1, 4))]
    values = [rng.choice(pool) if rng.random() < 0.4 else round(rng.uniform(-50, 50), 2) * scale for _ in range(length)]
    share = rng.choice([0, 0, 0.2, 0.5, 1])
    return [None if rng.random() < share else value for value in values]


def breakpoints(rng, count):
    n = max(count, 1)
    below = max(n - 1, 1)
    random_mark = [rng.randint(0, 10**6), 10**6]
    halfway = [[2 * rng.randint(0, n - 1) + 1, 2 * n], [2 * rng.randint(0, below - 1) + 1, 2 * below]]
    return [[0, 1], [1, 1], random_mark, [rng.randint(0, n), n], [rng.randint(0, below), below], *halfway]


def quantile_cases(rng):
    values = drawn_values(rng)
    numbers = [value for value in values if value is not None]
    fractions = breakpoints(rng, len(numbers))
    qs = [numerator / denominator for numerator, denominator in fractions]

    def answer(method):
        if not numbers:
            return ["#NUM!" for _ in qs]
        return [float(np.quantile(np.array(numbers, dtype=float), q, method=method)) for q in qs]

    return [{"function": "QUANTILE", "values": values, "q": fractions, "method": method, "expected": answer(method)} for method in METHODS]


def as_cell(value):
    return "#N/A" if math.isnan(value) else float(value)


def rank_case(rng):
    values = drawn_values(rng)
    method = rng.choice(RANK_METHODS)
    ascending = rng.random() < 0.6
    keys = [rng.randint(1, 3) for _ in values] if rng.random() < 0.4 else None
    series = pd.Series(values, dtype=float)
    ranking = series.groupby(keys) if keys else series
    expected = ranking.rank(method=method, ascending=ascending, pct=True)
    return {"function": "RANKS", "values": values, "method": method, "ascending": ascending, "by": keys, "expected": [as_cell(each) for each in expected]}


def main():
    rng = random.Random(SEED)
    quantiles = [each for _ in range(QUANTILE_CASES) for each in quantile_cases(rng)]
    ranks = [rank_case(rng) for _ in range(RANK_CASES)]
    payload = {"seed": SEED, "numpy": np.__version__, "pandas": pd.__version__, "cases": quantiles + ranks}
    OUT.write_text(json.dumps(payload) + "\n")


if __name__ == "__main__":
    main()
