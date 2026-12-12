# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.1.2", "numpy==2.5.2"]
# ///
"""Reference series for EWM, from pandas itself: Series.ewm(<kind>=decay, adjust=..., min_periods=...)
.mean(), .std() and .var() over columns drawn from a fixed seed, with blanks (None, pandas' NaN,
weighted as ignore_na=False weights it), leading blanks, constant runs, and the decays at the edges of
each kind's domain (alpha 1, span 1, com 0) and at alpha 0.5, where pandas 3.0.5's adjust=False mean took
its new weight differently across a gap (fixed in 3.1.2, GH 31178). NaN becomes "#N/A".

Writes tests/engine/fixtures/ewm-reference.json, which tests/engine/test_ewmReference.ts compares the
engine against at a relative error of 1e-9.
Regenerate with:  uv run tests/tools/generate_ewm_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
import random
from pathlib import Path

import pandas as pd

SEED = 20261210
CASES = 150
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "ewm-reference.json"
EDGE_DECAYS = {"alpha": [1, 0.5], "span": [1, 3], "com": [0, 1], "halflife": [1, 2]}
MIN_PERIODS = [None, 0, 1, 2, 3, 5, 2.7]
SCALES = [1, 1, 1, 1e-6, 1e8]
STATISTICS = ["mean", "std", "var"]


def drawn_decay(rng, kind):
    if rng.random() < 0.3:
        return rng.choice(EDGE_DECAYS[kind])
    if kind == "alpha":
        return round(rng.uniform(0.01, 1), 4)
    if kind == "span":
        return round(rng.uniform(1, 20), 3)
    if kind == "com":
        return round(rng.uniform(0, 10), 3)
    return round(rng.uniform(0.1, 10), 3)


def number(rng, scale):
    if rng.random() < 0.5:
        return rng.randint(-9, 9) * scale
    return round(rng.uniform(-50, 50), rng.randint(0, 3)) * scale


def column(rng):
    length = rng.randint(1, 20)
    scale = rng.choice(SCALES)
    if rng.random() < 0.15:
        constant = number(rng, scale)
        values = [constant] * length
    else:
        values = [number(rng, scale) for _ in range(length)]
    share = rng.choice([0, 0, 0.2, 0.5, 0.9])
    lead = rng.randint(0, 3) if rng.random() < 0.2 else 0
    return [None if index < lead or rng.random() < share else value for index, value in enumerate(values)]


def cells(series):
    return [("#N/A" if math.isnan(value) else float(value)) for value in series]


def case_group(rng):
    values = column(rng)
    kind = rng.choice(list(EDGE_DECAYS))
    decay = drawn_decay(rng, kind)
    adjust = rng.random() < 0.5
    min_periods = rng.choice(MIN_PERIODS)
    window = pd.Series(values, dtype=float).ewm(
        **{kind: decay}, adjust=adjust, min_periods=0 if min_periods is None else min_periods
    )
    base = {"values": values, "kind": kind, "decay": decay, "adjust": adjust, "min_periods": min_periods}
    return [{**base, "statistic": name, "expected": cells(getattr(window, name)())} for name in STATISTICS]


def main():
    rng = random.Random(SEED)
    groups = [case_group(rng) for _ in range(CASES)]
    payload = {"seed": SEED, "pandas": pd.__version__, "cases": [each for group in groups for each in group]}
    OUT.write_text(json.dumps(payload) + "\n")


if __name__ == "__main__":
    main()
