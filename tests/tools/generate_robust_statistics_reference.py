# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference answers for MAD, SEM, IQR, ENTROPY and VARIATION, from scipy.stats.

Writes tests/engine/fixtures/robust-statistics-reference.json, which
tests/engine/test_robustStatistics.ts compares the engine against. Each case is a formula over the
columns from A1, written with blanks ("") and text the engine skips as AVERAGE skips them; scipy is
given the numbers alone (ENTROPY's pairs where both cells are numbers). MAD is
median_abs_deviation (scale 1, "normal" or a number), SEM sem, IQR iqr, ENTROPY entropy (with q, the
Kullback-Leibler divergence; a base or e), VARIATION variation.

Where scipy answers NaN or infinity the engine answers the error of its Excel neighbour: MAD and IQR
without numbers #NUM! (MEDIAN, QUARTILE); SEM below two numbers, VARIATION without numbers or with a
mean of 0, and ENTROPY's weights summing to 0, #DIV/0!; ENTROPY's infinite divergence #NUM!.
The data is scaled by a power of 2 before scipy sees it, so that scipy's squares do not overflow
(scipy answers infinity for the SEM of values near 1e172), and the answer scaled back.
Regenerate with:  uv run tests/tools/generate_robust_statistics_reference.py
"""

import json
import math
import random
import warnings
from pathlib import Path

import numpy as np
from scipy import stats

SEED = 1409
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
NUM = "#NUM!"
DIV_ZERO = "#DIV/0!"
FILLERS = ["", "n/a"]
SIZES = [0, 1, 2, 3, 5, 8, 13, 40]

rng = random.Random(SEED)
cases = []


def text(value, error):
    return error if value is None or not math.isfinite(value) else repr(float(value))


def scipy_value(call):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return float(call())


def draw_numbers(size):
    kind = rng.choice(["normal", "integers", "scaled", "positive"])
    if kind == "normal":
        return [rng.gauss(rng.uniform(-50, 50), rng.uniform(0.1, 20)) for _ in range(size)]
    if kind == "integers":
        return [float(rng.randint(-3, 6)) for _ in range(size)]
    if kind == "scaled":
        scale = 10.0 ** rng.randint(-200, 200)
        return [rng.uniform(1, 9) * scale for _ in range(size)]
    return [rng.uniform(0, 5) for _ in range(size)]


def with_fillers(numbers):
    column = list(numbers)
    for _ in range(rng.randint(0, 3)):
        column.insert(rng.randint(0, len(column)), rng.choice(FILLERS))
    return column


def add(formula, columns, value):
    cases.append({"formula": formula, "columns": columns, "value": value})


def area(column, letter="A"):
    return f"{letter}1:{letter}{max(1, len(column))}"


def one_column_cases(numbers):
    column = with_fillers(numbers) or [""]
    # Scaled by a power of 2 (exact) so the squares neither overflow nor underflow; every statistic
    # here but VARIATION scales with the data, and VARIATION not at all.
    unit = 2.0 ** math.floor(math.log2(max(abs(x) for x in numbers))) if any(numbers) else 1.0
    data = np.array(numbers, dtype=float) / unit
    ref = area(column)
    mad_scale = rng.choice([None, "normal", 2.5])
    mad_arg = "" if mad_scale is None else (',"normal"' if mad_scale == "normal" else f",{mad_scale!r}")
    mad = None if len(data) == 0 else unit * scipy_value(lambda: stats.median_abs_deviation(data, scale=mad_scale or 1.0))
    add(f"=MAD({ref}{mad_arg})", [column], text(mad, NUM))
    add(f"=SEM({ref})", [column], text(None if len(data) < 2 else unit * scipy_value(lambda: stats.sem(data)), DIV_ZERO))
    add(f"=IQR({ref})", [column], text(None if len(data) == 0 else unit * scipy_value(lambda: stats.iqr(data)), NUM))
    add(f"=VARIATION({ref})", [column], text(None if len(data) == 0 else scipy_value(lambda: stats.variation(data)), DIV_ZERO))


def entropy_value(p, q, base):
    if sum(p) == 0 or (q is not None and sum(q) == 0):
        return DIV_ZERO
    value = scipy_value(lambda: stats.entropy(p, q, base=base))
    return text(value, NUM)


def entropy_cases(size):
    p = [rng.choice([0.0, rng.uniform(0, 3)]) for _ in range(size)]
    q = [rng.choice([0.0, rng.uniform(0, 3)]) if rng.random() < 0.2 else rng.uniform(0.1, 3) for _ in range(size)]
    base = rng.choice([None, 2.0, 10.0, 0.5])
    base_arg = "" if base is None else f",{base!r}"
    add(f"=ENTROPY({area(p)},,{base!r})" if base else f"=ENTROPY({area(p)})", [p or [""]], entropy_value(p, None, base) if p else DIV_ZERO)
    if size == 0:
        return
    p_column, q_column = list(p), list(q)
    blank_at = rng.randint(0, size)
    p_column.insert(blank_at, "")
    q_column.insert(blank_at, rng.uniform(0.1, 3))
    add(f"=ENTROPY({area(p_column)},{area(q_column, 'B')}{base_arg})", [p_column, q_column], entropy_value(p, q, base))


for size in SIZES:
    for _ in range(6):
        one_column_cases(draw_numbers(size))
        entropy_cases(size)

FIXTURES.joinpath("robust-statistics-reference.json").write_text(json.dumps({"cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases")
