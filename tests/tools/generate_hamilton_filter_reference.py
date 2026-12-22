# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["numpy==2.5.5", "statsmodels==0.15.0"]
# ///
"""Reference answers for HAMILTON.FILTER: statsmodels.tsa.filters.hamilton_filter over random walks with drift drawn
from a fixed seed, with the quarterly, monthly and annual (h, p) Hamilton recommends and others.

Writes tests/engine/fixtures/hamilton-filter-reference.json, which tests/engine/test_hamiltonFilterReference.ts
compares the engine against.
Regenerate with:  uv run tests/tools/generate_hamilton_filter_reference.py && yarn format
"""

import json
from pathlib import Path

import numpy as np
from statsmodels.tsa.filters.hamilton_filter import hamilton_filter

SEED = 4023
CASES = 30
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "hamilton-filter-reference.json"
SETTINGS = [(8, 4), (24, 12), (2, 1), (1, 1), (4, 2), (12, 3)]


def case(rng):
    h, p = SETTINGS[int(rng.integers(0, len(SETTINGS)))]
    length = int(rng.integers(2 * p + h, 2 * p + h + 200))
    values = np.round(100 + np.cumsum(rng.normal(0.3, 2, length)), 2)
    result = hamilton_filter(values, h=h, p=p)
    first = p + h - 1
    return {"values": values.tolist(), "h": h, "p": p, "trend": result.trend[first:].tolist(), "cycle": result.cycle[first:].tolist()}


def main():
    rng = np.random.default_rng(SEED)
    OUT.write_text(json.dumps({"cases": [case(rng) for _ in range(CASES)]}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
