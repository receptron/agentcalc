# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.1.2", "numpy==2.5.2"]
# ///
"""What pandas answers over no points, in the two places the engine meets them: a resample period with no
dates (resample("D").agg(function), the middle of three days) and a duration window with none
(rolling("1D", closed="left", min_periods=0), the first point's window). prod, which Rolling lacks as a
method, is apply(np.prod, raw=True) there, as on any window. NaN becomes "#N/A".

Writes tests/engine/fixtures/empty-window-reference.json, which tests/engine/test_emptyWindowReference.ts
compares RESAMPLE and ROLLING against.
Regenerate with:  uv run tests/tools/generate_empty_window_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "empty-window-reference.json"
EPOCH = pd.Timestamp("1899-12-30")
# Three days with the middle one empty; the first point's left-closed one-day window holds nothing.
DATES = [45292, 45294, 45294.5]
VALUES = [2.0, 3.0, 5.0]
FUNCTIONS = {"SUM": "sum", "COUNT": "count", "PRODUCT": "prod", "AVERAGE": "mean", "MAX": "max", "MIN": "min", "STDEV": "std", "MEDIAN": "median"}


def cell(value):
    return "#N/A" if math.isnan(value) else float(value)


def series():
    index = pd.DatetimeIndex([EPOCH + pd.Timedelta(days=serial) for serial in DATES])
    return pd.Series(VALUES, index=index, dtype=float)


def resampled(method):
    return cell(series().resample("D").agg(method).iloc[1])


def rolled(method):
    window = series().rolling("1D", closed="left", min_periods=0)
    answers = window.apply(np.prod, raw=True) if method == "prod" else getattr(window, method)()
    return cell(answers.iloc[0])


def main():
    cases = [{"function": name, "resample": resampled(method), "rolling": rolled(method)} for name, method in FUNCTIONS.items()]
    reference = {"pandas": pd.__version__, "numpy": np.__version__, "dates": DATES, "values": VALUES, "cases": cases}
    OUT.write_text(json.dumps(reference) + "\n")


if __name__ == "__main__":
    main()
