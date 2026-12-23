# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = ["numpy==2.2.6", "statsforecast==2.1.1"]
# ///
"""Reference forecasts for CROSTON from statsforecast itself.

CrostonClassic, CrostonSBA, CrostonOptimized, TSB(alpha_d, alpha_p) and ADIDA, each `.forecast(y, h)["mean"]`, over
intermittent series drawn from a fixed seed: sparse and dense demand, a single demand, demand only at the start or
the end, sizes far from 1, and no demand at all. Croston's classic method at another alpha has no statsforecast
model, so it is composed from statsforecast's own pieces (`_demand`, `_intervals`, `_ses_forecast`), as
`_croston_classic` composes them at 0.1.

CrostonOptimized and ADIDA choose their smoothing by golden-section search on the sum of squared errors, which
statsforecast's arm64 build computes with fused multiply-adds. Where that sum barely moves with alpha (a series
of two points has the same sum at every alpha), the search follows rounding noise and its answer depends on the
build. So each is also computed by `port_*` below, ses.cpp transcribed line for line in Python's unfused doubles,
which the engine must match closely; statsforecast's own answer is checked only where the sum is not flat.

Writes tests/engine/fixtures/croston-reference.json, which tests/engine/test_crostonReference.ts compares the
engine against. Regenerate with:
    uv run tests/tools/generate_croston_reference.py && yarn format
"""

import functools
import json
import random
from pathlib import Path

import numpy as np
from statsforecast.models import ADIDA, TSB, CrostonClassic, CrostonOptimized, CrostonSBA, _demand, _intervals, _ses_forecast

SEED = 20261223
CASES = 150
HORIZON = 3
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "croston-reference.json"
SCALES = [1, 1, 1, 1e-6, 1e7]
SHAPES = ["sparse", "dense", "single", "start", "end", "none", "counts"]


def drawn_series(rng):
    shape = rng.choice(SHAPES)
    n = rng.choice([1, 2, 3, rng.randint(4, 20), rng.randint(20, 120)])
    scale = rng.choice(SCALES)
    chance = {"sparse": 0.15, "dense": 0.7}.get(shape, 0.3)
    values = [scale * rng.uniform(0.5, 20) if rng.random() < chance else 0.0 for _ in range(n)]
    if shape == "counts":
        values = [float(rng.randint(1, 6)) if rng.random() < 0.3 else 0.0 for _ in range(n)]
    if shape in ("single", "start", "end", "none"):
        values = [0.0] * n
    if shape == "single":
        values[rng.randrange(n)] = scale * rng.uniform(0.5, 20)
    if shape == "start":
        values[0] = scale * rng.uniform(0.5, 20)
    if shape == "end":
        values[-1] = scale * rng.uniform(0.5, 20)
    return shape, values


GOLDEN_RATIO = (5**0.5 + 1) / 2
FLAT_GRID = 201
FLAT_SHARE = 1e-6


def port_sse(alpha, x):
    if len(x) < 2:
        return 0.0
    complement = 1.0 - alpha
    forecast, sse = x[0], 0.0
    for i in range(1, len(x)):
        forecast = alpha * x[i - 1] + complement * forecast
        err = x[i] - forecast
        sse += err * err
    return sse


def port_ses(x, alpha):
    if len(x) == 1:
        return x[0]
    complement = 1.0 - alpha
    fitted = x[0]
    for value in x[:-1]:
        fitted = alpha * value + complement * fitted
    return alpha * x[-1] + complement * fitted


def port_golden(x, lower=0.1, upper=0.3):
    a, b = lower, upper
    c, d = b - (b - a) / GOLDEN_RATIO, a + (b - a) / GOLDEN_RATIO
    fc, fd = port_sse(c, x), port_sse(d, x)
    while abs(b - a) >= 1e-12:
        if fc < fd:
            b, d, fd = d, c, fc
            c = b - (b - a) / GOLDEN_RATIO
            fc = port_sse(c, x)
        elif fd < fc:
            a, c, fc = c, d, fd
            d = a + (b - a) / GOLDEN_RATIO
            fd = port_sse(d, x)
        else:
            break
    return (b + a) / 2.0


def port_optimized(x):
    return port_ses(x, port_golden(x))


def is_flat(x):
    sums = [port_sse(0.1 + 0.2 * k / (FLAT_GRID - 1), x) for k in range(FLAT_GRID)]
    return max(sums) - min(sums) <= FLAT_SHARE * max(max(sums), 1e-300)


def intervals_of(values):
    positions = [at + 1 for at, value in enumerate(values) if value != 0]
    return [float(p - (positions[k - 1] if k else 0)) for k, p in enumerate(positions)]


def port_croston_optimized(values):
    sizes = [v for v in values if v > 0]
    if not sizes:
        return values[-1], False
    interval, size = port_optimized(intervals_of(values)), port_optimized(sizes)
    return (size / interval if interval != 0.0 else size), is_flat(sizes) or is_flat(intervals_of(values))


def port_chunks(values, level):
    lost = len(values) % level
    chunks = (len(values) - lost) // level
    if chunks < 1:
        return values[-1], False
    sums = [functools.reduce(lambda total, j: total + values[lost + k * level + j], range(level), 0.0) for k in range(chunks)]
    return (sums[0], False) if chunks == 1 else (port_optimized(sums), is_flat(sums))


def port_adida(values):
    if all(v == 0 for v in values):
        return 0.0, False
    intervals = intervals_of(values)
    level = round(float(np.mean(intervals)))
    forecast, flat_sum = port_chunks(values, level)
    return forecast / level, flat_sum


def flat(model, values):
    mean = model.forecast(y=np.array(values, dtype=float), h=HORIZON)["mean"]
    assert np.all(mean == mean[0])
    return float(mean[0])


def classic_at(values, alpha):
    y = np.array(values, dtype=float)
    sizes = _demand(y)
    if not sizes.size:
        return float(y[-1])
    size, _ = _ses_forecast(sizes, alpha)
    interval, _ = _ses_forecast(_intervals(y), alpha)
    return float(size / interval if interval != 0.0 else size)


def case(rng):
    shape, values = drawn_series(rng)
    alpha_d, alpha_p, alpha = round(rng.uniform(0.05, 0.9), 3), round(rng.uniform(0.05, 0.9), 3), round(rng.uniform(0.05, 0.9), 3)
    return {
        "shape": shape,
        "values": values,
        "alpha_d": alpha_d,
        "alpha_p": alpha_p,
        "alpha": alpha,
        "classic": flat(CrostonClassic(), values),
        "sba": flat(CrostonSBA(), values),
        "optimized": flat(CrostonOptimized(), values),
        "optimized_port": port_croston_optimized(values)[0] if any(values) else 0.0,
        "optimized_flat": port_croston_optimized(values)[1] if any(values) else False,
        "adida": flat(ADIDA(), values),
        "adida_port": port_adida(values)[0],
        "adida_flat": port_adida(values)[1],
        "tsb": flat(TSB(alpha_d=alpha_d, alpha_p=alpha_p), values),
        "classic_at": classic_at(values, alpha),
    }


def main():
    rng = random.Random(SEED)
    OUT.write_text(json.dumps({"seed": SEED, "cases": [case(rng) for _ in range(CASES)]}, indent=2) + "\n")


if __name__ == "__main__":
    main()
