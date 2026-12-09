# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference windows for ROLLING over a duration, from pandas itself: Series.rolling(duration,
closed=…, min_periods=…) over irregular dates drawn from a fixed seed (ties, fractional days, and
dates that fall as well as rise), each case with one function and the number of points in each window.
NaN becomes "#N/A". Dates are serial days (day 0 is 1899-12-30), read by pandas to the millisecond.

Writes tests/engine/fixtures/rolling-time-reference.json, which tests/engine/test_rollingTimeReference.ts
compares the engine against at a relative error of 1e-9.
Regenerate with:  uv run tests/tools/generate_rolling_time_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
import random
from pathlib import Path

import pandas as pd

SEED = 20261209
CASES = 400
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "rolling-time-reference.json"
EPOCH = pd.Timestamp("1899-12-30")
MS_PER_DAY = 86_400_000
FIRST_SERIAL = 45000
STEPS = [0, 0, 1, 1, 2, 3, 5, 0.5, 0.25, 1 / 24, 1 / 48, 7]
WINDOWS = ["D", "1D", "2D", "3D", "7D", "1.5D", "12h", "36h", "90min", "1D12h", "3600s"]
CLOSED = [None, "right", "left", "both", "neither"]
MIN_PERIODS = [None, 0, 1, 2, 3]
FUNCTIONS = {"SUM": "sum", "AVERAGE": "mean", "MAX": "max", "MIN": "min", "COUNT": "count", "STDEV": "std", "MEDIAN": "median"}


def cells(series):
    return [("#N/A" if math.isnan(value) else float(value)) for value in series]


def serial_dates(rng, length):
    serials = [FIRST_SERIAL + rng.randint(0, 50) + rng.choice([0, 0.25, 0.5])]
    for _ in range(length - 1):
        serials.append(serials[-1] + rng.choice(STEPS))
    return serials[::-1] if rng.random() < 0.25 else serials


def case(rng):
    length = rng.randint(1, 14)
    dates = serial_dates(rng, length)
    values = [rng.randint(-9, 9) if rng.random() < 0.6 else round(rng.uniform(-50, 50), 2) for _ in range(length)]
    window, closed, min_periods = rng.choice(WINDOWS), rng.choice(CLOSED), rng.choice(MIN_PERIODS)
    function = rng.choice(list(FUNCTIONS))
    index = [EPOCH + pd.to_timedelta(round(serial * MS_PER_DAY), unit="ms") for serial in dates]
    series = pd.Series(values, index=pd.DatetimeIndex(index), dtype=float)
    options = {"closed": closed or "right", "min_periods": 1 if min_periods is None else min_periods}
    rolled = series.rolling(window, **options)
    points = series.rolling(window, closed=options["closed"], min_periods=0).count()
    return {
        "window": window,
        "closed": closed,
        "minPeriods": min_periods,
        "function": function,
        "dates": dates,
        "values": values,
        "points": [int(count) for count in points],
        "expected": cells(getattr(rolled, FUNCTIONS[function])()),
    }


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
