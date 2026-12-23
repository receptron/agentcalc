# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.2.6", "pandas==2.3.3", "utilsforecast==0.2.17", "statsmodels==0.15.0"]
# ///
"""Reference answers for FORECAST.SCORE and DM.TEST.

FORECAST.SCORE: utilsforecast.losses' mase and rmsse (scaled by the in-sample seasonal naive errors of a training
series), smape, wape, quantile_loss (pinball at q), coverage and winkler_score of a [lo, hi] interval at a level,
each over one series. DM.TEST: statsmodels' diebold_mariano_test(y, forecast_a, forecast_b, criterion, power,
harvey_adj, horizon) with its default lags, statistic, p-value and lags used.

Series are drawn from a fixed seed: seasonal and trending training series, holdouts with forecast noise, intervals
that sometimes miss, magnitudes far from 1, a training series with missing points (NaN, a blank cell to the
engine), and actual and forecast both 0 at some points (smape's 0/0 read as 0); then a few fixed cases at the edges
of the float range and with identical forecasts. A NaN answer is written null (the engine's #DIV/0!), an infinite
score "overflow" (its #NUM!).

Writes tests/engine/fixtures/forecast-score-reference.json, which tests/engine/test_forecastScoreReference.ts
compares the engine against. Regenerate with:
    uv run tests/tools/generate_forecast_score_reference.py && yarn format
"""

import json
import math
import random
from pathlib import Path

import numpy as np
import pandas as pd
from statsmodels.tsa.stattools import diebold_mariano_test
from utilsforecast import losses

SEED = 20261222
SCORE_CASES = 120
DM_CASES = 120
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "forecast-score-reference.json"
SCALES = [1, 1, 1, 1e-7, 1e9]
SEASONS = [1, 1, 2, 4, 7, 12]
LEVELS = [80, 90, 95, 99]
LOSSES = ["mse", "mae", "mad", "mape", 1.5, 3]


def seasonal_series(rng, length, season, scale, start=0):
    pattern = [rng.uniform(-3, 3) for _ in range(season)]
    level, slope = rng.uniform(5, 20), rng.uniform(-0.3, 0.3)
    return [scale * (level + slope * (start + t) + pattern[(start + t) % season] + rng.gauss(0, 1)) for t in range(length)]


def number_or_none(value):
    return None if value is None or not math.isfinite(value) else float(value)


def score_or_marker(value):
    """A score, "overflow" for an infinite one (the engine's #NUM!), None for NaN (its #DIV/0!)."""
    return "overflow" if value is not None and math.isinf(value) else number_or_none(value)


def loss_frame(actual, columns):
    return pd.DataFrame({"unique_id": "s", "ds": range(len(actual)), "y": actual, **columns})


def single(frame, model):
    return score_or_marker(frame[model].iloc[0])


def scores(actual, forecast, lo, hi, train, season, q, level):
    frame = loss_frame(actual, {"m": forecast, f"m-lo-{level}": lo, f"m-hi-{level}": hi})
    train_frame = pd.DataFrame({"unique_id": "s", "ds": range(len(train)), "y": train})
    return {
        "mase": single(losses.mase(frame, ["m"], season, train_frame), "m"),
        "rmsse": single(losses.rmsse(frame, ["m"], season, train_frame), "m"),
        "smape": single(losses.smape(frame, ["m"]), "m"),
        "wape": single(losses.wape(frame, ["m"]), "m"),
        "pinball": single(losses.quantile_loss(frame, {"m": "m"}, q=q), "m"),
        "coverage": single(losses.coverage(frame, ["m"], level), "m"),
        "winkler": single(losses.winkler_score(frame, ["m"], level), "m"),
    }


def score_case(rng):
    season = rng.choice(SEASONS)
    scale = rng.choice(SCALES)
    n_train = rng.randint(season + 2, 60)
    n = rng.randint(1, 24)
    series = seasonal_series(rng, n_train + n, season, scale)
    train, actual = series[:n_train], series[n_train:]
    if rng.random() < 0.2:
        for at in rng.sample(range(n_train), min(3, n_train // 4)):
            train[at] = float("nan")
    forecast = [y + scale * rng.gauss(0, 1.5) for y in actual]
    if rng.random() < 0.15:
        for at in rng.sample(range(n), max(1, n // 3)):
            actual[at] = forecast[at] = 0.0
    width = [scale * rng.uniform(0.5, 4) for _ in actual]
    lo = [f - w for f, w in zip(forecast, width)]
    hi = [f + w for f, w in zip(forecast, width)]
    q = round(rng.uniform(0.05, 0.95), 3)
    level = rng.choice(LEVELS)
    return {
        "actual": actual,
        "forecast": forecast,
        "lo": lo,
        "hi": hi,
        "train": [number_or_none(value) for value in train],
        "season": season,
        "q": q,
        "level": level,
        "scores": scores(actual, forecast, lo, hi, train, season, q, level),
    }


def dm_answer(actual, first, second, horizon, loss, harvey):
    criterion, power = ("poly", loss) if isinstance(loss, float) or isinstance(loss, int) else (loss, 2)
    result = diebold_mariano_test(np.array(actual), np.array(first), np.array(second), criterion=criterion, power=power, harvey_adj=harvey, horizon=horizon)
    return [number_or_none(result.statistic), number_or_none(result.pvalue), result.lags]


def dm_case(rng):
    scale = rng.choice(SCALES)
    n = rng.choice([3, 5, 27, 64, rng.randint(6, 30), rng.randint(30, 120)])
    actual = seasonal_series(rng, n, 1, scale)
    first = [y + scale * rng.gauss(0, 1) for y in actual]
    second = [y + scale * rng.gauss(rng.uniform(-0.5, 0.5), rng.uniform(0.8, 1.6)) for y in actual]
    horizon = min(rng.choice([1, 1, 2, 3, 5]), n)
    loss = rng.choice(LOSSES)
    harvey = rng.random() < 0.5
    return {
        "actual": actual,
        "first": first,
        "second": second,
        "horizon": horizon,
        "loss": loss,
        "harvey": harvey,
        "answer": dm_answer(actual, first, second, horizon, loss, harvey),
    }


def fixed_score_case(actual, forecast, lo, hi, train, q=0.5):
    fields = {"actual": actual, "forecast": forecast, "lo": lo, "hi": hi, "train": train, "season": 1, "q": q, "level": 95}
    return {"kind": "score", **fields, "scores": scores(actual, forecast, lo, hi, train, 1, q, 95)}


def fixed_dm_case(actual, first, second, loss, horizon=1):
    fields = {"actual": actual, "first": first, "second": second, "horizon": horizon, "loss": loss, "harvey": False}
    return {"kind": "dm", **fields, "answer": dm_answer(actual, first, second, horizon, loss, False)}


# Values whose sums, squares or powers leave the float range or reach its subnormals, where the engine follows
# the libraries' floating point (rows that come out NaN skipped as pandas skips them); identical forecasts, a
# differential of no spread; and differentials whose window sums would overflow, or lose a centred digit or the
# centre itself.
BIG = 2.0**53
FIXED_CASES = [
    fixed_score_case([1e308, 1.0], [-1e308, 1.0], [0.0, 0.0], [1.0, 2.0], [1.0, 2.0, 4.0]),
    fixed_score_case([0.0, 1.0], [0.0, 1.0], [1e308, 0.0], [-1e308, 1.0], [1.0, 2.0, 4.0]),
    fixed_score_case([1e308], [-1e308], [0.0], [1.0], [1.0, 2.0, 4.0]),
    fixed_score_case([1e308], [0.0], [0.0], [1.0], [0.0, 1e308]),
    fixed_score_case([-1e308, 1.0], [1e308, 0.0], [0.0, 0.0], [1.0, 2.0], [1.0, 2.0, 4.0], q=0.0),
    fixed_score_case([-1e308, 1.0], [1e308, 0.0], [0.0, 0.0], [1.0, 2.0], [1.0, 2.0, 4.0], q=1.0),
    fixed_dm_case([0.0] * 4, [0.0, 0.0, 1e154, 1e154], [0.0] * 4, "mae"),
    fixed_dm_case([0.0] * 4, [BIG - 1, BIG + 2, BIG - 1, BIG], [0.0] * 4, "mae"),
    fixed_dm_case([0.0] * 16384, [1.0 + (at % 2) * 2.0**-40 for at in range(16384)], [0.0] * 16384, "mae"),
    fixed_dm_case([0.0] * 4, [1.0, 1.0, 1.0, 1.0 + 2.0**-52], [0.0] * 4, "mae", horizon=4),
    fixed_score_case([1e308, 1.0], [9e307, 2.0], [8e307, 0.0], [1e308, 3.0], [1.0, 2.0, 4.0, 7.0]),
    fixed_score_case([5e-324, 0.0], [0.0, 0.0], [0.0, 0.0], [1.0, 1.0], [1.0, 2.0, 4.0]),
    fixed_dm_case([0.0, 0.0, 0.0], [1e150, 1e-20, 2e-20], [1e150, 0.0, 0.0], "mse"),
    fixed_dm_case([1.0, 2.0, 3.0, 4.0], [1.5, 2.5, 2.0, 4.5], [1.5, 2.5, 2.0, 4.5], "mse"),
    fixed_dm_case([0.0, 0.0, 0.0, 0.0], [2.0**110, 2.0**111, 3 * 2.0**110, 2.0**112], [0.0, 2.0**110, 0.0, 2.0**110], 10),
]


def main():
    rng = random.Random(SEED)
    drawn = [{"kind": "score", **score_case(rng)} for _ in range(SCORE_CASES)] + [{"kind": "dm", **dm_case(rng)} for _ in range(DM_CASES)]
    cases = {"seed": SEED, "cases": drawn + FIXED_CASES}
    OUT.write_text(json.dumps(cases, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
