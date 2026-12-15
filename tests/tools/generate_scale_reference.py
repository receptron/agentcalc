# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "scikit-learn==1.10.0"]
# ///
"""Reference answers for SCALE and the numpy interp it relies on.

SCALE's methods are scikit-learn 1.10.0's MinMaxScaler(feature_range), MaxAbsScaler, RobustScaler(quantile_range)
and QuantileTransformer(output_distribution="uniform" | "normal", subsample=None), each fitted and applied to the
whole table (fit_transform). Tables mix spread values, repeated values, constant columns, columns whose spread
is below scikit-learn's ten-epsilon cut, and huge values; heights cross numpy's nanmedian switch at 600 rows
and the 1000 quantiles. A non-finite answer is recorded as null (the engine's #NUM!).

The interp cases are np.interp over rising knots with repeats, at points inside, on and outside them.

Writes tests/engine/fixtures/scale-reference.json and tests/engine/fixtures/numpy-interp-reference.json, which
tests/engine/test_scale.ts compares the engine against. Regenerate with:
    uv run tests/tools/generate_scale_reference.py && yarn format
"""

import json
import math
import random
import warnings
from pathlib import Path

import numpy as np
from sklearn.preprocessing import MaxAbsScaler, MinMaxScaler, QuantileTransformer, RobustScaler

FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
SEED = 76
HEIGHTS = [1, 2, 3, 5, 8, 20, 37, 599, 600, 601, 1200]
INTERP_CASES = 60
# Two machine epsilons: steps that keep a column's spread under scikit-learn's ten-epsilon cut.
TINY_SPREAD_STEP = 2 * np.finfo(float).eps
# Either side of a slope that overflows between two quantiles, so a share passes 1 (scipy's ppf: NaN).
OVERFLOWING_SLOPE_TAIL = 1498

random.seed(SEED)


def spread_column(height):
    return [round(random.gauss(0, 10) * 10**random.randint(-2, 2), 6) for _ in range(height)]


def tied_column(height):
    return [float(random.randint(-3, 3)) for _ in range(height)]


def constant_column(height):
    value = round(random.uniform(-5, 5), 3)
    return [value] * height


def tiny_spread_column(height):
    base = round(random.uniform(1, 2), 3)
    return [base + random.randint(0, 2) * TINY_SPREAD_STEP for _ in range(height)]


def huge_column(height):
    return [random.choice([1, -1]) * random.uniform(1, 1.7) * 1e308 for _ in range(height)]


ORDINARY_COLUMN_KINDS = [spread_column, tied_column, constant_column, tiny_spread_column]
# One column in this many is drawn huge instead of ordinary.
HUGE_COLUMN_SHARE = 0.1


def table(height):
    width = random.randint(1, 3)
    kinds = [random.choice(ORDINARY_COLUMN_KINDS) if random.random() < 1 - HUGE_COLUMN_SHARE else huge_column for _ in range(width)]
    columns = [kind(height) for kind in kinds]
    return [list(row) for row in zip(*columns)]


def scaler(method, scale_range):
    if method == "minmax":
        return MinMaxScaler(feature_range=tuple(scale_range or (0, 1)))
    if method == "maxabs":
        return MaxAbsScaler()
    if method == "robust":
        return RobustScaler(quantile_range=tuple(scale_range or (25, 75)))
    output = "uniform" if method == "quantile" else "normal"
    return QuantileTransformer(output_distribution=output, subsample=None)


METHODS = [
    ("minmax", None),
    ("minmax", [-1, 1]),
    ("minmax", [2, 7.5]),
    ("maxabs", None),
    ("robust", None),
    ("robust", [10, 90]),
    ("robust", [0, 100]),
    ("robust", [50, 50]),
    ("quantile", None),
    ("quantile_normal", None),
]
# Tables this tall or taller take the methods whose rules depend on the height (nanmedian's switch, the 1000
# quantiles) and one of the others drawn at random, rather than every method.
FULL_COVERAGE_HEIGHT = 100
TALL_METHODS = [("robust", None), ("quantile", None), ("quantile_normal", None)]
TALL_EXTRA_METHODS = [("minmax", None), ("minmax", [-1, 1]), ("minmax", [2, 7.5]), ("maxabs", None)]


def finite_or_none(value):
    return value if math.isfinite(value) else None


def scale_case(data, method, scale_range):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        answer = scaler(method, scale_range).fit_transform(np.array(data, dtype=float))
    expected = [[finite_or_none(float(value)) for value in row] for row in answer]
    return {"data": data, "method": method, "range": scale_range, "expected": expected}


def scale_cases():
    cases = []
    for height in HEIGHTS:
        data = table(height)
        methods = METHODS if height < FULL_COVERAGE_HEIGHT else [random.choice(TALL_EXTRA_METHODS), *TALL_METHODS]
        cases.extend(scale_case(data, method, scale_range) for method, scale_range in methods)
    middle_huge = [[1.0], [1.5e308], [1.6e308]]
    cases.append(scale_case(middle_huge, "robust", None))
    # Constant columns past ordinary sizes: a magnitude below the ten-epsilon cut, one the 1e-7 bounds cannot
    # move, and a huge middle on each side of nanmedian's 600-row switch (the masked median doubles it).
    cases.append(scale_case([[1e-16]] * 3, "maxabs", None))
    cases.append(scale_case([[1e10]] * 3, "quantile_normal", None))
    cases.extend(scale_case([[1e308]] * height, "robust", None) for height in (599, 601))
    steep = [-1.0] * OVERFLOWING_SLOPE_TAIL + [1e-305, 1.0000001e-305, 1.0000002e-305, 1.0000002e-305] + [1.0] * OVERFLOWING_SLOPE_TAIL
    cases.extend(scale_case([[value] for value in steep], method, None) for method in ("quantile", "quantile_normal"))
    # Two values closer than BOUNDS_THRESHOLD: both meet the lower bound test, which wins.
    cases.append(scale_case([[0.0], [1e-9]], "quantile_normal", None))
    return cases


def interp_case():
    """Knots rising with repeats; in some cases a run of NaN knots, as an overflowed quantile leaves, where the
    answer depends on the search numpy carries from one point to the next."""
    count = random.randint(1, 40)
    knots = sorted(float(random.randint(-12, 12)) / 2 for _ in range(count))
    if count > 4 and random.random() < 0.4:
        start = random.randint(1, count - 2)
        for at in range(start, min(start + random.randint(1, 4), count - 1)):
            knots[at] = math.nan
    values = [round(random.uniform(-3, 3), 4) for _ in range(count)]
    xs = [float(random.randint(-28, 28)) / 4 for _ in range(30)] + [k for k in knots[:3] if math.isfinite(k)]
    answers = np.interp(xs, knots, values).tolist()
    return {"knots": [finite_or_none(k) for k in knots], "values": values, "xs": xs, "expected": [finite_or_none(a) for a in answers]}


def write(name, cases):
    (FIXTURES / name).write_text(json.dumps({"cases": cases}) + "\n")
    print(f"wrote {len(cases)} cases to {name}")


write("scale-reference.json", scale_cases())
write("numpy-interp-reference.json", [interp_case() for _ in range(INTERP_CASES)])
