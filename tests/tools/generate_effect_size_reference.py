# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference values for COHEN.D, HEDGES.G and BOOTSTRAP.CI.

Writes tests/engine/fixtures/effect-size-reference.json, which tests/engine/test_effectSizes.ts
compares the engine against. Columns go from column A; "" is a blank cell.

COHEN.D and HEDGES.G are numpy over the formulas pingouin documents for compute_effsize and
convert_effsize (pingouin itself is not a dependency): the pooled standard deviation for
independent groups, the root of the two variances' average for paired ones (the rows where both
hold a number), and g = d (1 - 3 / (4 (n1 + n2) - 9)).

BOOTSTRAP.CI draws its resamples from the engine's Mulberry32 stream (copied below, index
floor(u * n), resample after resample), so its bootstrap distribution is rebuilt here with numpy
from the same draws; the interval is then scipy's own: scipy.stats.quantile at alpha and 1 - alpha
(percentile and basic), and at the points scipy.stats._resampling._bca_interval answers (BCa).
The script also asserts that scipy.stats.bootstrap with its own random draws lands near the
engine's BCa interval for the mean, so the copied rule is the one scipy runs.

Regenerate with:  python3 tests/tools/generate_effect_size_reference.py
(or uv run tests/tools/generate_effect_size_reference.py)
"""

import json
from decimal import Decimal, getcontext
from fractions import Fraction
import math
import random
import warnings
from pathlib import Path

import numpy as np
from scipy import stats
from scipy.stats._resampling import _bca_interval

SEED = 1240
# Digits for the exact standard deviation's root: far past a double's, so rounding it to one is rounding once.
getcontext().prec = 60
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
UINT32 = 2**32
MASK = UINT32 - 1
MULBERRY_INCREMENT = 0x6D2B79F5
DIV_ZERO = "#DIV/0!"
NUM = "#NUM!"
CASES_PER_SHAPE = 10
# How far scipy's own random resamples may sit from the engine's interval, as a share of its width.
SCIPY_AGREEMENT = 0.15
SCIPY_CHECKS = 3

rng = random.Random(SEED)
cases = []


def exact_mean(x, axis=-1):
    """The mean from math.fsum's correctly rounded sum. numpy's pairwise sum can put a resample's mean
    on the wrong side of the estimate when the two are an ulp apart; BCa counts which side each falls,
    so the reference keeps the order exact arithmetic gives (as the engine's AVERAGE does)."""
    return np.apply_along_axis(lambda row: math.fsum(row) / len(row), axis, np.asarray(x, dtype=float))


def exact_sample_deviation(x, axis=-1):
    """The sample standard deviation worked in exact arithmetic and rounded once. numpy's rounded sums of
    squares move a resample's or a jackknife sample's spread by an ulp, and BCa's acceleration and
    sides follow those ulps; the engine sums them compensated, so the reference keeps exact arithmetic."""

    def deviation(row):
        values = [Fraction(v) for v in row]
        center = sum(values) / len(values)
        variance = sum((v - center) ** 2 for v in values) / (len(values) - 1)
        return float((Decimal(variance.numerator) / Decimal(variance.denominator)).sqrt())

    return np.apply_along_axis(deviation, axis, np.asarray(x, dtype=float))


ENGINE_STATISTICS = {"AVERAGE": exact_mean, "MEDIAN": np.median, "LAMBDA(x,STDEV.S(x))": exact_sample_deviation}


def uniform_stream(seed):
    """The engine's Mulberry32 (uniformStream in src/engine/functions/random-math.ts)."""
    state = seed & MASK

    def next_uniform():
        nonlocal state
        state = (state + MULBERRY_INCREMENT) & MASK
        mixed = ((state ^ (state >> 15)) * (state | 1)) & MASK
        spread = (mixed ^ ((mixed + (((mixed ^ (mixed >> 7)) * (mixed | 61)) & MASK)) & MASK)) & MASK
        return (spread ^ (spread >> 14)) / UINT32

    return next_uniform


def text(value):
    return DIV_ZERO if value is None or not np.isfinite(value) else repr(float(value))


def add(formula, columns, value):
    cases.append({"formula": formula, "columns": columns, "value": text(value)})


def ranges(columns):
    return ",".join(f"{'AB'[i]}1:{'AB'[i]}{max(len(c), 1)}" for i, c in enumerate(columns))


def numbers(column):
    return np.array([v for v in column if v != ""], dtype=float)


def effect_size(first, second, paired):
    if paired:
        rows = [(a, b) for a, b in zip(first, second) if a != "" and b != ""]
        x, y = np.array([a for a, _ in rows], dtype=float), np.array([b for _, b in rows], dtype=float)
    else:
        x, y = numbers(first), numbers(second)
    if len(x) < 2 or len(y) < 2:
        return None, None
    nx, ny = len(x), len(y)
    if paired:
        spread = np.sqrt((x.var(ddof=1) + y.var(ddof=1)) / 2)
    else:
        spread = np.sqrt(((nx - 1) * x.var(ddof=1) + (ny - 1) * y.var(ddof=1)) / (nx + ny - 2))
    if spread == 0:
        return None, None
    d = (x.mean() - y.mean()) / spread
    return d, d * (1 - 3 / (4 * (nx + ny) - 9))


def add_effect_sizes(first, second, paired):
    d, g = effect_size(first, second, paired)
    flag = ",TRUE" if paired else ""
    add(f"=COHEN.D({ranges([first, second])}{flag})", [first, second], d)
    add(f"=HEDGES.G({ranges([first, second])}{flag})", [first, second], g)


def bootstrap_distribution(data, statistic, resamples, seed):
    return statistic(np.array(resample_rows(data, resamples, seed)), axis=-1)


def interval(data, statistic, theta_b, confidence, method):
    alpha = (1 - confidence) / 2
    if method == "bca":
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            low, high = _bca_interval((data,), statistic, -1, alpha, theta_b, None, np)[:2]
        points = np.array([low, high])
    else:
        points = np.array([alpha, 1 - alpha])
    ci = stats.quantile(theta_b, points)
    if method == "basic":
        theta = statistic(data, axis=-1)
        return 2 * theta - ci[1], 2 * theta - ci[0]
    return ci[0], ci[1]


def resample_rows(data, resamples, seed):
    next_uniform = uniform_stream(seed)
    n = len(data)
    return [[data[int(next_uniform() * n)] for _ in range(n)] for _ in range(resamples)]


def sides_are_exact(data, resamples, seed, theta_b):
    """Whether each resample's mean falls on the side of the estimate (below, equal, above) in floats
    that it falls in exact arithmetic. Where a mean sits within rounding of the estimate the side
    depends on how the sum was rounded, so such data are left out of the fixture."""
    estimate = sum(map(Fraction, data)) / len(data)
    float_estimate = float(exact_mean(np.array(data)))
    exact_means = [sum(map(Fraction, row)) / len(data) for row in resample_rows(data, resamples, seed)]
    exact_sides = [int(mean > estimate) - int(mean < estimate) for mean in exact_means]
    float_sides = [int(value > float_estimate) - int(value < float_estimate) for value in theta_b.tolist()]
    return exact_sides == float_sides


def add_bootstrap(data, name, confidence, resamples, seed, method):
    statistic = ENGINE_STATISTICS[name]
    theta_b = bootstrap_distribution(data, statistic, resamples, seed)
    if name == "AVERAGE" and not sides_are_exact(data, resamples, seed, theta_b):
        return None
    low, high = interval(np.array(data), statistic, theta_b, confidence, method)
    formula = f'=BOOTSTRAP.CI(A1:A{len(data)},{name},{confidence!r},{resamples},{seed},"{method}")'
    # scipy answers NaN (with a warning) where BCa's points are not numbers; the engine #NUM!.
    values = [NUM] if not (np.isfinite(low) and np.isfinite(high)) else [text(low), text(high)]
    cases.append({"formula": formula, "columns": [data], "values": values})
    return low, high


def check_against_scipy(data):
    """scipy.stats.bootstrap with its own draws lands near the engine's BCa interval for the mean."""
    added = add_bootstrap(data, "AVERAGE", 0.95, 9999, 0, "bca")
    if added is None:
        return False
    low, high = added
    result = stats.bootstrap((np.array(data),), np.mean, n_resamples=99999, rng=np.random.default_rng(SEED))
    width = high - low
    gap = max(abs(result.confidence_interval.low - low), abs(result.confidence_interval.high - high))
    assert gap <= SCIPY_AGREEMENT * width, (data, (low, high), result.confidence_interval)
    return True


def sample(n, spread=10.0, shift=0.0):
    return [round(rng.gauss(shift, spread), 2) for _ in range(n)]


def tied(n):
    return [float(rng.randint(1, 5)) for _ in range(n)]


def with_blanks(column):
    return [v if rng.random() > 0.2 else "" for v in column]


# The independent groups of different sizes, ties, blanks; paired rows with blanks; tiny groups.
for _ in range(CASES_PER_SHAPE):
    add_effect_sizes(sample(rng.randint(2, 15)), sample(rng.randint(2, 15), rng.uniform(1, 20), rng.uniform(-10, 10)), False)
    add_effect_sizes(tied(rng.randint(2, 12)), tied(rng.randint(2, 12)), False)
    n = rng.randint(3, 15)
    add_effect_sizes(with_blanks(sample(n)), with_blanks(sample(n, 5, 3)), True)
    add_effect_sizes(with_blanks(sample(n)), sample(n, 5, 3), False)
add_effect_sizes([1.0], [2.0, 3.0], False)
add_effect_sizes([2.0, 2.0], [2.0, 2.0], False)
add_effect_sizes([1.0, 2.0, 3.0, 4.0, 5.0], [3.0, 4.0, 5.0, 6.0, 8.0], True)

for _ in range(CASES_PER_SHAPE):
    data = sample(rng.randint(5, 25), rng.uniform(1, 30), rng.uniform(-20, 50))
    name = rng.choice(list(ENGINE_STATISTICS))
    add_bootstrap(data, name, rng.choice([0.8, 0.9, 0.95, 0.99]), rng.choice([50, 200, 999]), rng.randint(0, MASK), rng.choice(["bca", "percentile", "basic"]))
for method in ("bca", "percentile", "basic"):
    add_bootstrap(tied(12), "MEDIAN", 0.9, 300, 7, method)
    add_bootstrap([3.0, 1.0, 4.0, 1.0, 5.0, 9.0, 2.0, 6.0], "AVERAGE", 0.95, 999, 0, method)
checked = 0
while checked < SCIPY_CHECKS:
    checked += check_against_scipy(sample(rng.randint(15, 40), rng.uniform(1, 30), rng.uniform(-20, 50)))

FIXTURES.mkdir(parents=True, exist_ok=True)
(FIXTURES / "effect-size-reference.json").write_text(json.dumps({"seed": SEED, "cases": cases}, indent=2) + "\n")
print(f"{len(cases)} cases")
