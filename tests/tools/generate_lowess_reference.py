# /// script
# requires-python = ">=3.12"
# dependencies = ["statsmodels==0.15.0", "numpy==2.5.2"]
# ///
"""LOWESS against statsmodels' lowess: writes tests/engine/fixtures/lowess-reference.json.

Run: uv run tests/tools/generate_lowess_reference.py

statsmodels sorts the points with numpy's default argsort, which is not stable, so among tied x the
order it fits them in is the sort algorithm's. The script sorts stably itself and passes
is_sorted=True; where x has no ties it checks that this is exactly statsmodels' own default call.

When a pass fits the points to within rounding, the next pass's robustness weights are residuals of
rounding size over six times a median of rounding size, so they are decided by the last bits of the
arithmetic (statsmodels' compiled sums and fused multiply-adds against the engine's). Such a case is
marked "rounding_decides" and the engine is not held to statsmodels' digits there.
"""

import json
from pathlib import Path

import numpy as np
from statsmodels.nonparametric.smoothers_lowess import lowess

SEED = 20261211
CASES = 200
ROUNDING_SCALE = 1e-9
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "lowess-reference.json"


def fitted(y, x, frac, it, delta):
    order = np.argsort(x, kind="stable")
    sorted_fit = lowess(y[order], x[order], frac=frac, it=it, delta=delta, is_sorted=True, return_sorted=False)
    answer = np.empty_like(y)
    answer[order] = sorted_fit
    if np.unique(x).size == x.size:
        assert np.array_equal(answer, lowess(y, x, frac=frac, it=it, delta=delta, return_sorted=False))
    return answer


def rounding_decides(y, x, frac, it, delta):
    """Whether a pass before the last leaves a median absolute residual at rounding size."""
    scale = ROUNDING_SCALE * max(1.0, float(np.max(np.abs(y))))
    medians = [np.median(np.abs(y - fitted(y, x, frac, passes, delta))) for passes in range(it)]
    return bool(any(median < scale for median in medians))


def drawn_x(rng, n):
    shape = rng.choice(["uniform", "integers", "grid"])
    if shape == "uniform":
        return shape, rng.uniform(-50, 50, n).round(4)
    if shape == "integers":
        return shape, rng.integers(0, max(2, n // 2), n).astype(float)
    return shape, np.arange(n, dtype=float) * float(rng.choice([0.5, 1, 3]))


def drawn_y(rng, x):
    kind = rng.choice(["curve", "outliers", "steps"], p=[0.45, 0.45, 0.1])
    if kind == "steps":
        return kind, np.floor(x / max(1.0, float(np.ptp(x)) / 3 if x.size else 1.0)).astype(float)
    y = np.sin(x / rng.uniform(2, 15)) * rng.uniform(1, 20) + rng.normal(0, rng.uniform(0.1, 3), x.size)
    if kind == "outliers" and x.size:
        spikes = rng.integers(0, x.size, max(1, x.size // 8))
        y[spikes] += rng.choice([-1, 1], spikes.size) * rng.uniform(20, 60, spikes.size)
    return kind, y.round(4)


def drawn_options(rng, x):
    frac = float(rng.choice([2 / 3, round(float(rng.uniform(0, 1)), 4), 0.0, 1.0], p=[0.2, 0.6, 0.1, 0.1]))
    it = int(rng.integers(0, 6))
    spread = float(np.ptp(x)) if x.size else 0.0
    delta = 0.0 if rng.random() < 0.5 else round(float(rng.uniform(0, 0.3)) * spread, 4)
    return {"frac": frac, "it": it, "delta": delta}


def case(name, x, y, options):
    x, y = np.asarray(x, dtype=float), np.asarray(y, dtype=float)
    fit = fitted(y, x, options["frac"], options["it"], options["delta"])
    decides = rounding_decides(y, x, options["frac"], options["it"], options["delta"])
    return {"shape": name, "x": x.tolist(), "y": y.tolist(), **options, "fitted": fit.tolist(), "rounding_decides": decides}


DEFAULTS = {"frac": 2 / 3, "it": 3, "delta": 0.0}
LINE_X = [1, 2, 3, 4, 5, 6, 7, 8]
LINE_Y = [2, 4, 5, 4, 5, 7, 8, 9]
FIXED = [
    ("example", LINE_X, LINE_Y, DEFAULTS),
    ("example_frac", LINE_X, LINE_Y, {**DEFAULTS, "frac": 0.3}),
    ("example_no_robust", LINE_X, LINE_Y, {**DEFAULTS, "it": 0}),
    ("example_delta", LINE_X, LINE_Y, {**DEFAULTS, "delta": 2.5}),
    ("one", [3], [7], DEFAULTS),
    ("two", [1, 2], [5, 1], DEFAULTS),
    ("constant_y", [1, 2, 3, 4, 5], [4, 4, 4, 4, 4], DEFAULTS),
    ("all_tied_x", [2, 2, 2, 2], [1, 5, 3, 9], DEFAULTS),
    ("tied_x", [1, 1, 2, 2, 3, 5, 5, 8], [3, 1, 4, 1, 5, 9, 2, 6], DEFAULTS),
    ("unsorted", [5, 1, 4, 2, 8, 3], [10, 2, 7, 4, 15, 5], {**DEFAULTS, "frac": 0.5}),
    ("outlier", list(range(1, 13)), [1, 2, 3, 4, 5, 40, 7, 8, 9, 10, 11, 12], DEFAULTS),
]


def main():
    rng = np.random.default_rng(SEED)
    cases = [case(name, x, y, options) for name, x, y, options in FIXED]
    for _ in range(CASES):
        n = int(rng.integers(1, 80))
        x_shape, x = drawn_x(rng, n)
        y_shape, y = drawn_y(rng, x)
        cases.append(case(f"{x_shape}/{y_shape}", x, y, drawn_options(rng, x)))
    OUT.write_text(json.dumps({"statsmodels": "0.15.0", "numpy": "2.5.2", "seed": SEED, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
