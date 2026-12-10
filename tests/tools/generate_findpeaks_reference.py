# /// script
# requires-python = ">=3.12"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2"]
# ///
"""FINDPEAKS against scipy.signal.find_peaks: writes tests/engine/fixtures/findpeaks-reference.json.

Run: uv run tests/tools/generate_findpeaks_reference.py

Among peaks of equal height, scipy's distance filter keeps them in numpy argsort's order, which is
stable (the later peak first) up to 16 candidates and depends on the sort algorithm beyond. Where
that matters, the expected answer is scipy's own selection run with a priority that breaks ties by
position (later first), and the case says so in "tie_order".
"""

import json
from pathlib import Path

import numpy as np
from scipy.signal import find_peaks, peak_prominences
from scipy.signal._peak_finding_utils import _select_by_peak_distance

SEED = 20261211
CASES = 160
INSERTION_SORT_SIZE = 16
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "findpeaks-reference.json"


def drawn_series(rng):
    n = int(rng.integers(1, 120))
    shape = rng.choice(["wave", "integers", "plateaus", "walk"])
    if shape == "wave":
        t = np.arange(n)
        return shape, (np.sin(t / rng.uniform(1, 6)) * rng.uniform(1, 50) + rng.normal(0, rng.uniform(0.01, 5), n)).round(6)
    if shape == "integers":
        return shape, rng.integers(0, int(rng.integers(2, 8)), n).astype(float)
    if shape == "plateaus":
        return shape, np.repeat(rng.integers(0, 6, max(1, n // 3)), rng.integers(1, 5, max(1, n // 3)))[:n].astype(float)
    return shape, np.cumsum(rng.normal(0, 1, n)).round(4)


def drawn_filters(rng, x):
    spread = float(np.ptp(x)) if x.size else 1.0
    filters = {}
    if rng.random() < 0.5:
        filters["height"] = float(np.round(rng.uniform(x.min(), x.max()) if x.size else 0, 4))
    if rng.random() < 0.5:
        filters["distance"] = float(rng.choice([1, 1.5, 2, 3, 4.2, 7, 20]))
    if rng.random() < 0.5:
        filters["prominence"] = float(np.round(rng.uniform(0, spread), 4))
    return filters


def has_unstable_ties(x, filters):
    candidates, _ = find_peaks(x, height=filters.get("height"))
    heights = x[candidates]
    return "distance" in filters and candidates.size > INSERTION_SORT_SIZE and np.unique(heights).size < heights.size


def stable_peaks(x, filters):
    """find_peaks with ties in the distance filter broken by position, the later first."""
    peaks, _ = find_peaks(x, height=filters.get("height"))
    order = np.lexsort((peaks, x[peaks]))
    priority = np.empty(peaks.size)
    priority[order] = np.arange(peaks.size)
    peaks = peaks[_select_by_peak_distance(peaks, priority, np.float64(filters["distance"]))]
    if "prominence" in filters:
        peaks = peaks[peak_prominences(x, peaks)[0] >= filters["prominence"]]
    return peaks


def answer(x, filters):
    if x.size < 3:
        return [], False
    unstable = has_unstable_ties(x, filters)
    peaks = stable_peaks(x, filters) if unstable else find_peaks(x, **filters)[0]
    prominences = peak_prominences(x, peaks)[0] if peaks.size else []
    return [[int(p) + 1, float(x[p]), float(q)] for p, q in zip(peaks, prominences)], bool(unstable)


FIXED = [
    ("issue", [0, 2, 1, 3, 7, 4, 2, 6, 5, 1, 8, 0], [{}, {"prominence": 3}, {"distance": 4}, {"height": 5}, {"height": 6}, {"prominence": 4}, {"height": 2, "distance": 2, "prominence": 1}]),
    ("plateau", [0, 1, 2, 2, 3, 1, 0, 2, 2, 0, 1, 1, 1, 1, 0], [{}]),
    ("ends", [5, 1, 5], [{}]),
    ("two", [1, 2], [{}]),
    ("flat", [3, 3, 3, 3], [{}]),
    ("tied_distance", [0, 5, 0, 5, 0, 5, 0, 5, 0, 3, 0, 5, 0], [{"distance": d} for d in (2, 3, 5, 7)]),
]


def case(name, values, filters):
    x = np.array(values, dtype=float)
    peaks, unstable = answer(x, filters)
    return {"shape": name, "values": x.tolist(), "filters": filters, "peaks": peaks, "tie_order": "stable" if unstable else "scipy"}


def main():
    rng = np.random.default_rng(SEED)
    cases = [case(name, values, filters) for name, values, many in FIXED for filters in many]
    for _ in range(CASES):
        shape, x = drawn_series(rng)
        cases.append(case(shape, x.tolist(), drawn_filters(rng, x)))
    OUT.write_text(json.dumps({"scipy": "1.18.1", "numpy": "2.5.2", "seed": SEED, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
