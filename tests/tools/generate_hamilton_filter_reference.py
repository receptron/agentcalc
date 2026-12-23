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
# (values, h, p): a lag nearly dependent on the constant, which statsmodels' pseudo-inverse drops (also with subnormal
# values), two tiny nearly parallel lags of which it keeps one, a trend near the largest number, and the fewest values
# the engine takes, 2p + h.
FIXED = [
    ([1e-20, 2e-20, 3e-20, 1.0], 1, 1),
    ([1e-310, 2e-310, 3e-310, 1.0], 1, 1),
    ([1.192e-15, 1.192e-15, -1.192e-15, -4.6488e-16, -7.2712e-16, 1.192e-15, 0.0, 0.0, 0.0, 1.0], 4, 2),
    ([0.0, 0.0, 0.0, 0.0, 1e308, 1e308, 1e308, 1e308], 4, 1),
    ([3.0, 1.0, 4.0, 1.0, 5.0, 9.0, 2.0, 6.0, 5.0, 3.0, 5.0, 8.0, 9.0, 7.0, 9.0, 3.0], 8, 4),
]


def case(rng):
    h, p = SETTINGS[int(rng.integers(0, len(SETTINGS)))]
    length = int(rng.integers(2 * p + h, 2 * p + h + 200))
    return filtered(np.round(100 + np.cumsum(rng.normal(0.3, 2, length)), 2), h, p)


def filtered(values, h, p):
    values = np.asarray(values, dtype=float)
    result = hamilton_filter(values, h=h, p=p)
    first = p + h - 1
    return {"values": values.tolist(), "h": h, "p": p, "trend": result.trend[first:].tolist(), "cycle": result.cycle[first:].tolist()}


def main():
    rng = np.random.default_rng(SEED)
    cases = [case(rng) for _ in range(CASES)] + [filtered(*fixed) for fixed in FIXED]
    OUT.write_text(json.dumps({"cases": cases}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
