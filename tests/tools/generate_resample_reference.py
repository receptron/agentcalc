# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.1.2", "numpy==2.5.2"]
# ///
"""Reference periods for RESAMPLE, from pandas itself: DataFrame.resample(rule).agg(function) over dates
drawn from a fixed seed (unsorted, with ties and times of day), for every rule family RESAMPLE reads:
fixed lengths, weeks with their anchor, months, quarters and years at either end with their anchor, and
multiples. Each case keeps every period pandas lays out, empty ones included, with its label, each
column's answer, how many numbers it held and how many dates fell in it (0 for an empty period). NaN becomes "#N/A"; a blank value is None (NaN to pandas).
Dates are serial days (day 0 is 1899-12-30), read by pandas to the millisecond.

Writes tests/engine/fixtures/resample-reference.json, which tests/engine/test_resampleReference.ts
compares the engine against at a relative error of 1e-9.
Regenerate with:  uv run tests/tools/generate_resample_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
import random
from pathlib import Path

import pandas as pd

SEED = 20261209
CASES = 400
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "resample-reference.json"
EPOCH = pd.Timestamp("1899-12-30")
MS_PER_DAY = 86_400_000
MINUTES_PER_DAY = 1440
FIRST_SERIAL = 40000
# rule -> the span of days its dates are drawn over
RULES = {
    "D": 20, "3D": 40, "h": 2, "6h": 5, "90min": 1, "30s": 0.01,
    "W": 80, "W-MON": 80, "W-WED": 80, "W-SAT": 80, "2W": 150,
    "MS": 400, "ME": 400, "2MS": 700, "3ME": 900,
    "QS": 1200, "QE": 1200, "QS-FEB": 1200, "QE-NOV": 1200, "QE-JAN": 1200, "2QS": 2000,
    "YS": 3000, "YE": 3000, "YS-APR": 3000, "YE-MAR": 3000,
}
FUNCTIONS = {"SUM": "sum", "AVERAGE": "mean", "MAX": "max", "MIN": "min", "COUNT": "count", "STDEV": "std", "MEDIAN": "median"}


def cell(value):
    return "#N/A" if math.isnan(value) else float(value)


def serial_dates(rng, length, span):
    serials = [FIRST_SERIAL + round(rng.random() * span * MINUTES_PER_DAY) / MINUTES_PER_DAY for _ in range(length)]
    if rng.random() < 0.3:
        serials = [math.floor(serial) for serial in serials]
    if length > 1 and rng.random() < 0.2:
        serials[-1] = serials[0]
    return serials


def value(rng):
    if rng.random() < 0.15:
        return None
    return rng.randint(-9, 9) if rng.random() < 0.6 else round(rng.uniform(-50, 50), 2)


def case(rng):
    rule = rng.choice(list(RULES))
    length = rng.randint(1, 12)
    width = rng.choice([1, 1, 2])
    dates = serial_dates(rng, length, RULES[rule])
    columns = [[value(rng) for _ in range(length)] for _ in range(width)]
    function = rng.choice(list(FUNCTIONS))
    index = pd.DatetimeIndex([EPOCH + pd.to_timedelta(round(serial * MS_PER_DAY), unit="ms") for serial in dates])
    frame = pd.DataFrame({f"c{column}": pd.Series(cells, dtype=float).to_numpy() for column, cells in enumerate(columns)}, index=index)
    answers = frame.resample(rule).agg(FUNCTIONS[function])
    counts = frame.resample(rule).count()
    sizes = frame.resample(rule).size()
    return {
        "rule": rule,
        "function": function,
        "dates": dates,
        "rows": [[column[row] for column in columns] for row in range(length)],
        "labels": [(stamp - EPOCH) / pd.Timedelta(days=1) for stamp in answers.index],
        "expected": [[cell(answer) for answer in row] for row in answers.to_numpy()],
        "counts": [[int(count) for count in row] for row in counts.to_numpy()],
        "sizes": [int(size) for size in sizes.to_numpy()],
    }


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
