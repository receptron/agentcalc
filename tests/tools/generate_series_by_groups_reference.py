# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.1.2"]
# ///
"""Reference answers for the `by` argument of ROLLING, EXPANDING, EWM, FILLNA, INTERPOLATE, ZSCORE and
RESAMPLE, from pandas itself: groupby(keys, dropna=False, sort=False) with rolling (a count, or a duration
on dates), expanding, ewm, ffill / bfill / fillna, interpolate and the z-score run within each group, and
groupby(keys).resample(rule) on dates. The transforms are taken through transform(), so the answers come
in input order. A key of None is a blank cell, its own group as dropna=False keeps it; keys differ by more
than case, since the engine compares text without regard to case.

NaN becomes "#N/A", except ZSCORE's, which the engine writes "#DIV/0!" (a group of one point, or of equal
values). ROLLING, EXPANDING and ZSCORE take numbers only, as the engine refuses a gap there; EWM, FILLNA
and INTERPOLATE hold blanks (pandas' NaN). Duration windows read dates that rise within each group, and
RESAMPLE's functions are SUM and COUNT, which answer an empty period as pandas does (0).

Two cases stay out because the engine answers them differently from pandas 3.1.2 with or without by: a
duration window left empty by min_periods 0 (pandas NaN, the engine the function of one blank cell), and
EWM with adjust=FALSE over a gap, whose weighting pandas 3.1.2 changed from 3.0.5 (the engine follows
3.0.5). So min_periods is at least 1 for a duration window, and EWM with adjust=FALSE reads no blanks.

Writes tests/engine/fixtures/series-by-groups-reference.json, which
tests/engine/test_seriesByGroupsReference.ts compares the engine against at a relative error of 1e-9.
Regenerate with:  uv run tests/tools/generate_series_by_groups_reference.py && yarn format
"""

import json
import math
import random
from pathlib import Path

import pandas as pd

SEED = 1648
CASES = 50
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "series-by-groups-reference.json"
KEYS = ["north", "south", "east", None]
SECOND_KEYS = ["x", "y"]
EPOCH = pd.Timestamp("1899-12-30")
FIRST_SERIAL = 45000
AGGREGATES = {"SUM": "sum", "AVERAGE": "mean", "MAX": "max", "MIN": "min"}
CLOSED = ["right", "left", "both", "neither"]
EWM_KINDS = {"alpha": "alpha", "span": "span", "com": "com", "halflife": "halflife"}
RESAMPLE_RULES = ["D", "2D", "W", "MS"]


def number(rng):
    return rng.randint(-9, 9) if rng.random() < 0.5 else round(rng.uniform(-50, 50), 2)


def holed(rng, length):
    return [None if rng.random() < 0.25 else number(rng) for _ in range(length)]


def cells(values, nan="#N/A"):
    return [nan if isinstance(v, float) and math.isnan(v) else v for v in values]


def keys_table(rng, length, width):
    pools = [KEYS[: rng.randint(1, len(KEYS))], SECOND_KEYS]
    return [[rng.choice(pools[column]) for column in range(width)] for _ in range(length)]


def grouped(keys, values, dates=None):
    width = len(keys[0])
    names = [f"k{column}" for column in range(width)]
    data = {**{name: [row[column] for row in keys] for column, name in enumerate(names)}, "v": pd.Series(values, dtype=float)}
    if dates is not None:
        data["d"] = [EPOCH + pd.to_timedelta(round(serial * 86_400_000), unit="ms") for serial in dates]
    frame = pd.DataFrame(data)
    return frame, frame.groupby(names, dropna=False, sort=False)


def rising_dates(rng, length):
    serial = FIRST_SERIAL + rng.randint(0, 5)
    dates = []
    for _ in range(length):
        dates.append(serial)
        serial += rng.choice([0, 0.5, 1, 1, 2, 3, 6])
    return dates


def duration_case(rng, keys, values):
    dates = rising_dates(rng, len(values))
    _, groups = grouped(keys, values, dates)
    days = rng.choice([1, 2, 3, 7])
    closed = rng.choice(CLOSED)
    minimum = rng.choice([None, 1, 2])
    name = rng.choice(list(AGGREGATES))

    def window(group):
        series = group.set_index("d")["v"]
        rolled = series.rolling(f"{days}D", closed=closed, min_periods=1 if minimum is None else minimum)
        return pd.Series(rolled.agg(AGGREGATES[name]).to_numpy(), index=group.index)

    answers = pd.concat([window(group) for _, group in groups]).sort_index()
    args = [f'"{days}D"', name, "" if minimum is None else str(minimum), "DATES", f'"{closed}"']
    return {"formula": "ROLLING", "args": args, "dates": dates, "expected": cells(answers.tolist())}


def transform_cases(rng, keys):
    length = len(keys)
    numbers = [number(rng) for _ in range(length)]
    gaps = holed(rng, length)
    _, by = grouped(keys, numbers)
    _, by_gaps = grouped(keys, gaps)
    window = rng.randint(1, 3)
    minimum = rng.randint(0, window)
    name = rng.choice(list(AGGREGATES))
    rolled = by["v"].transform(lambda s: s.rolling(window, min_periods=minimum).agg(AGGREGATES[name]))
    least = rng.randint(1, 3)
    expanded = by["v"].transform(lambda s: s.expanding(least).agg(AGGREGATES[name]))
    kind = rng.choice(list(EWM_KINDS))
    decay = rng.choice([0.3, 0.5]) if kind == "alpha" else rng.choice([2, 3.5])
    adjust = rng.random() < 0.5
    ewm_values = gaps if adjust else numbers
    _, by_ewm = grouped(keys, ewm_values)
    ewm = by_ewm["v"].transform(lambda s: s.ewm(**{EWM_KINDS[kind]: decay}, adjust=adjust).mean())
    fill = number(rng)
    zscore = by["v"].transform(lambda s: (s - s.mean()) / s.std())
    return [
        {"formula": "ROLLING", "args": [str(window), name, str(minimum)], "values": numbers, "expected": cells(rolled.tolist())},
        {"formula": "EXPANDING", "args": [name, str(least)], "values": numbers, "expected": cells(expanded.tolist())},
        {"formula": "EWM", "args": [str(decay), f'"{kind}"', "", "TRUE" if adjust else "FALSE"], "values": ewm_values, "expected": cells(ewm.tolist())},
        {"formula": "FILLNA", "args": ['"ffill"'], "values": gaps, "expected": cells(by_gaps["v"].ffill().tolist())},
        {"formula": "FILLNA", "args": ['"bfill"'], "values": gaps, "expected": cells(by_gaps["v"].bfill().tolist())},
        {"formula": "FILLNA", "args": [str(fill)], "values": gaps, "expected": cells(by_gaps["v"].transform(lambda s: s.fillna(fill)).tolist())},
        {"formula": "INTERPOLATE", "args": [], "values": gaps, "expected": cells(by_gaps["v"].transform(lambda s: s.interpolate()).tolist())},
        {"formula": "ZSCORE", "args": [], "values": numbers, "expected": cells(zscore.tolist(), "#DIV/0!")},
    ]


def resample_case(rng, keys):
    length = len(keys)
    dates = sorted(FIRST_SERIAL + rng.randint(0, 40) + rng.choice([0, 0.25]) for _ in range(length))
    rng.shuffle(dates)
    gaps = holed(rng, length)
    _, groups = grouped(keys, gaps, dates)
    rule = rng.choice(RESAMPLE_RULES)
    name = rng.choice(["SUM", "COUNT"])
    resampled = groups.resample(rule, on="d")["v"].agg("sum" if name == "SUM" else "count")
    width = len(keys[0])
    rows = []
    for index, answer in resampled.items():
        *key, stamp = index if isinstance(index, tuple) else (index,)
        key = [None if isinstance(k, float) and math.isnan(k) else k for k in key[:width]]
        rows.append([*key, (stamp - EPOCH) / pd.Timedelta(days=1), float(answer)])
    return {"formula": "RESAMPLE", "args": [f'"{rule}"', name], "dates": dates, "values": gaps, "expected": rows}


def case_group(rng):
    width = rng.choice([1, 1, 2])
    length = rng.randint(width, 12)
    keys = keys_table(rng, length, width)
    values = [number(rng) for _ in range(length)]
    duration = {**duration_case(rng, keys, values), "values": values}
    return [{**each, "keys": keys} for each in [*transform_cases(rng, keys), duration, resample_case(rng, keys)]]


def main():
    rng = random.Random(SEED)
    cases = [each for _ in range(CASES) for each in case_group(rng)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
