# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "scikit-learn==1.10.0"]
# ///
"""Reference answers for POLYFEATURES, SPLINEFEATURES, KFOLD and the numpy linspace SPLINEFEATURES relies on.

POLYFEATURES is scikit-learn 1.10.0's PolynomialFeatures(degree, interaction_only, include_bias).fit_transform
with get_feature_names_out; SPLINEFEATURES is SplineTransformer(n_knots, degree).fit_transform; KFOLD is the
test fold of each row from KFold(n_splits, shuffle, random_state).split, numbered from 1. Tables mix spread
values, ties, constant columns, columns whose spread is a few epsilons, huge values whose products or spacing
overflow. A non-finite answer is recorded as null (the engine's #NUM!).

The linspace cases are np.linspace over vectors of starts and stops, some with a zero step among others.

Writes tests/engine/fixtures/{polyfeatures,splinefeatures,kfold,numpy-linspace}-reference.json, which
tests/engine/test_features.ts compares the engine against. Regenerate with:
    uv run tests/tools/generate_features_reference.py && yarn format
"""

import json
import math
import random
import warnings
from pathlib import Path

import numpy as np
from sklearn.model_selection import KFold
from sklearn.preprocessing import PolynomialFeatures, SplineTransformer

FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
SEED = 7676
POLY_CASES = 140
SPLINE_CASES = 140
LINSPACE_CASES = 60
POLY_WIDTHS = [1, 2, 3, 4]
POLY_HEIGHTS = [1, 2, 5, 12]
POLY_DEGREES = [0, 1, 2, 3, 4, 5]
SPLINE_WIDTHS = [1, 2, 3]
SPLINE_HEIGHTS = [2, 3, 7, 30]
SPLINE_KNOTS = [2, 3, 4, 5, 7, 10]
SPLINE_DEGREES = [0, 1, 2, 3, 4]
KFOLD_ROWS = [2, 3, 7, 10, 25, 200, 1001]
KFOLD_MOST_FOLDS = 12
MAX_SEED = 2**32 - 1
LINSPACE_WIDTHS = [1, 2, 3, 4]
LINSPACE_COUNTS = [0, 1, 2, 3, 5, 8]

# Column draws, as typed data would hold them: a spread column is normal(0, SPREAD_SD) times 10 to a power
# within ±SPREAD_POWER, rounded to TYPED_DIGITS; a tied one whole numbers within ±TIE_LIMIT; a constant one a
# whole number within ±TIE_LIMIT; a tiny-spread one 1 plus whole multiples (up to TINY_STEPS) of an epsilon;
# a huge one ±HUGE_SCALE times a draw from [1, 2), whose square or spacing overflows.
SPREAD_SD = 3
SPREAD_POWER = 2
TYPED_DIGITS = 6
TIE_LIMIT = 4
TINY_STEPS = 4
HUGE_SCALE = 1e200
OVERFLOWING_SPREAD = 1e308
OVERFLOWING_KNOTS = 4
OVERFLOWING_DEGREE = 3
# Two values a subnormal step apart: the knot spacing is so small that the de Boor weight overflows to inf,
# so the basis is NaN (#NUM!) in that column only, beside an ordinary column.
SUBNORMAL_SPACED_TABLE = [[3e-308, 1.5], [3.1e-308, -2.0], [3.05e-308, 4.0]]
SUBNORMAL_KNOTS = 2
SUBNORMAL_DEGREES = [1, 2, 3]
# The chance of each flag being TRUE.
FLAG_CHANCE = 0.5
KINDS = ["spread", "spread", "spread", "tied", "constant", "tiny", "huge"]

rng = random.Random(SEED)


def spread_value():
    return round(rng.gauss(0, SPREAD_SD) * 10 ** rng.randint(-SPREAD_POWER, SPREAD_POWER), TYPED_DIGITS)


def column(kind, height):
    if kind == "tied":
        return [float(rng.randint(-TIE_LIMIT, TIE_LIMIT)) for _ in range(height)]
    if kind == "constant":
        return [float(rng.randint(-TIE_LIMIT, TIE_LIMIT))] * height
    if kind == "tiny":
        return [1 + rng.randint(0, TINY_STEPS) * np.finfo(float).eps for _ in range(height)]
    if kind == "huge":
        return [rng.choice([-1, 1]) * HUGE_SCALE * (1 + rng.random()) for _ in range(height)]
    return [spread_value() for _ in range(height)]


def table(width, height):
    columns = [column(rng.choice(KINDS), height) for _ in range(width)]
    return [[columns[c][r] for c in range(width)] for r in range(height)]


def finite_or_null(rows):
    return [[float(v) if math.isfinite(v) else None for v in row] for row in rows]


def poly_case(data, degree, interaction_only, include_bias):
    model = PolynomialFeatures(degree=degree, interaction_only=interaction_only, include_bias=include_bias)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        answer = model.fit_transform(np.array(data, dtype=float))
    names = [str(name) for name in model.get_feature_names_out()]
    return {
        "data": data,
        "degree": degree,
        "interactionOnly": interaction_only,
        "includeBias": include_bias,
        "names": names,
        "expected": finite_or_null(answer.tolist()),
    }


def poly_cases():
    cases = []
    while len(cases) < POLY_CASES:
        degree, include_bias = rng.choice(POLY_DEGREES), rng.random() < FLAG_CHANCE
        if degree == 0 and not include_bias:
            continue
        data = table(rng.choice(POLY_WIDTHS), rng.choice(POLY_HEIGHTS))
        cases.append(poly_case(data, degree, rng.random() < FLAG_CHANCE, include_bias))
    return cases


def spline_case(data, n_knots, degree):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        answer = SplineTransformer(n_knots=n_knots, degree=degree).fit_transform(np.array(data, dtype=float))
    return {"data": data, "knotCount": n_knots, "degree": degree, "expected": finite_or_null(answer.tolist())}


def overflowing_table(height):
    spread = [-OVERFLOWING_SPREAD, OVERFLOWING_SPREAD] + [spread_value() for _ in range(height - 2)]
    return [[value, spread_value()] for value in spread]


def spline_cases():
    cases = [spline_case(overflowing_table(height), OVERFLOWING_KNOTS, OVERFLOWING_DEGREE) for height in SPLINE_HEIGHTS]
    cases += [spline_case(SUBNORMAL_SPACED_TABLE, SUBNORMAL_KNOTS, degree) for degree in SUBNORMAL_DEGREES]
    while len(cases) < SPLINE_CASES:
        data = table(rng.choice(SPLINE_WIDTHS), rng.choice(SPLINE_HEIGHTS))
        cases.append(spline_case(data, rng.choice(SPLINE_KNOTS), rng.choice(SPLINE_DEGREES)))
    return cases


def kfold_numbers(n, k, seed):
    splitter = KFold(n_splits=k) if seed is None else KFold(n_splits=k, shuffle=True, random_state=seed)
    numbers = [0] * n
    for fold, (_train, test) in enumerate(splitter.split(np.zeros((n, 1)))):
        for row in test:
            numbers[row] = fold + 1
    return numbers


def kfold_cases():
    cases = []
    for n in KFOLD_ROWS:
        for k in sorted({2, min(n, 3), min(n, 5), min(n, KFOLD_MOST_FOLDS), n}):
            for seed in [None, 0, 42, MAX_SEED, rng.randint(0, MAX_SEED)]:
                cases.append({"rows": n, "folds": k, "seed": seed, "expected": kfold_numbers(n, k, seed)})
    return cases


def linspace_case():
    width = rng.choice(LINSPACE_WIDTHS)
    starts = [spread_value() for _ in range(width)]
    stops = [rng.choice([start, spread_value()]) for start in starts]
    count = rng.choice(LINSPACE_COUNTS)
    answer = np.linspace(np.array(starts), np.array(stops), num=count)
    return {"starts": starts, "stops": stops, "count": count, "expected": finite_or_null(answer.tolist())}


def write(name, cases):
    (FIXTURES / name).write_text(json.dumps({"cases": cases}) + "\n")
    print(f"wrote {len(cases)} cases to {name}")


write("polyfeatures-reference.json", poly_cases())
write("splinefeatures-reference.json", spline_cases())
write("kfold-reference.json", kfold_cases())
write("numpy-linspace-reference.json", [linspace_case() for _ in range(LINSPACE_CASES)])
