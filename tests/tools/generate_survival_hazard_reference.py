# /// script
# requires-python = ">=3.10"
# dependencies = ["lifelines==0.30.3", "pandas==2.3.3"]
# ///
"""Reference answers for NELSONAALEN and RMST, from lifelines itself, over samples drawn from a fixed seed.

lifelines 0.30.3 needs pandas below 3, so this script runs apart from the other references, with pandas 2.3.3.

Each case is durations, event flags (1 the event, 0 censored), group labels and a horizon. Durations come from
a small pool of whole numbers so that events and censorings often share a time, sometimes from fractions.

NELSONAALEN: lifelines.NelsonAalenFitter(nelson_aalen_smoothing=…).fit(durations, events): at each time with an
event, the event table's at_risk and observed, cumulative_hazard_, the variance (the fitter's _cumulative_sq)
and confidence_interval_ (95%). Both smoothing settings are recorded.

RMST: lifelines.utils.restricted_mean_survival_time(KaplanMeierFitter().fit(…), t=horizon, return_variance=True)
for all subjects and for each group in order of first appearance. The variance is E[min(T, horizon)²] − RMST², the
second moment summed exactly over lifelines' Kaplan-Meier steps: lifelines integrates it with quad, which
on a step curve misses by up to a part in a hundred (recorded as lifelines_variance, not compared).

Writes tests/engine/fixtures/survival-hazard-reference.json, which tests/engine/test_survivalHazardReference.ts
compares the engine against.
Regenerate with:  uv run tests/tools/generate_survival_hazard_reference.py && yarn format
"""

import json
import random
import warnings
from pathlib import Path

from lifelines import KaplanMeierFitter, NelsonAalenFitter
from lifelines.utils import restricted_mean_survival_time

SEED = 20261214
CASES = 200
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "survival-hazard-reference.json"
LABELS = [[0, 1], [1, 2, 3], ["a", "b"], ["a", "b", "c", "d"]]


def hazard(durations, events, smoothing):
    fit = NelsonAalenFitter(nelson_aalen_smoothing=smoothing).fit(durations, events)
    table = fit.event_table
    times = [t for t in table.index if table.loc[t, "observed"] > 0]
    lower, upper = fit.confidence_interval_.columns
    return {
        "times": [float(t) for t in times],
        "at_risk": [int(table.loc[t, "at_risk"]) for t in times],
        "events": [int(table.loc[t, "observed"]) for t in times],
        "cumulative_hazard": [float(fit.cumulative_hazard_.loc[t].iloc[0]) for t in times],
        "variance": [float(fit._cumulative_sq.loc[t]) for t in times],
        "lower": [float(fit.confidence_interval_.loc[t, lower]) for t in times],
        "upper": [float(fit.confidence_interval_.loc[t, upper]) for t in times],
    }


def second_moment(fit, horizon):
    """2∫₀^horizon t·S(t) dt summed exactly over the steps of lifelines' own Kaplan-Meier curve."""
    curve = fit.survival_function_.iloc[:, 0]
    starts = [float(t) for t in curve.index if t < horizon]
    ends = starts[1:] + [float(horizon)]
    return sum(float(curve.loc[start]) * (end * end - start * start) for start, end in zip(starts, ends))


def rmst(durations, events, horizon):
    """lifelines' RMST (a sum over the Kaplan-Meier steps) and the variance of min(T, horizon) from the exact
    second moment of the same curve. lifelines' own variance integrates t·S(t) with quad, which on a step
    curve can miss by a part in a hundred; it is recorded as lifelines_variance and not compared."""
    fit = KaplanMeierFitter().fit(durations, events)
    mean = float(restricted_mean_survival_time(fit, t=horizon))
    return [mean, second_moment(fit, horizon) - mean * mean]


def lifelines_variance(durations, events, horizon):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return float(restricted_mean_survival_time(KaplanMeierFitter().fit(durations, events), t=horizon, return_variance=True)[1])


def rmst_by_group(durations, events, groups, horizon):
    order = list(dict.fromkeys(groups))
    rows = []
    for label in order:
        picked = [(d, e) for d, e, g in zip(durations, events, groups) if g == label]
        rows.append([label, *rmst([p[0] for p in picked], [p[1] for p in picked], horizon)])
    return rows


def durations_of(rng, size):
    if rng.random() < 0.2:
        return [round(rng.uniform(0.01, 20), 2) for _ in range(size)]
    top = rng.choice([3, 6, 12, 40])
    return [rng.randint(1, top) for _ in range(size)]


def case(rng):
    size = rng.choice([1, 2, 3, 5, 8, 10, 15, 20, 30, 60])
    durations = durations_of(rng, size)
    rate = rng.choice([0.0, 0.3, 0.5, 0.7, 1.0])
    events = [1 if rng.random() < rate else 0 for _ in range(size)]
    labels = rng.choice(LABELS)
    groups = [rng.choice(labels) for _ in range(size)]
    horizon = rng.choice([0, round(rng.uniform(0, max(durations)), 2), max(durations), max(durations) * 2, float(rng.choice(durations))])
    return {
        "durations": durations,
        "events": events,
        "groups": groups,
        "horizon": horizon,
        "smoothed": hazard(durations, events, True),
        "discrete": hazard(durations, events, False),
        "rmst": rmst(durations, events, horizon),
        "lifelines_variance": lifelines_variance(durations, events, horizon),
        "rmst_groups": rmst_by_group(durations, events, groups, horizon),
    }


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "lifelines": "0.30.3", "pandas": "2.3.3", "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
