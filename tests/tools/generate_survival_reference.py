# /// script
# requires-python = ">=3.10"
# dependencies = ["statsmodels==0.15.0", "numpy==2.5.2"]
# ///
"""Reference answers for KAPLANMEIER and LOGRANK.TEST, from statsmodels itself, over samples drawn from a
fixed seed.

Each case is durations, event flags (1 the event, 0 censored) and group labels. Durations are drawn from
a small pool of whole numbers so that events and censorings often share a time (a subject censored at t
is still at risk at t), sometimes from fractions; some samples have no event, some only events, some end
censored. Small samples often put the survival curve exactly on 0.5, where the median's strict rule
decides.

KAPLANMEIER: statsmodels.duration.survfunc.SurvfuncRight(time, status): surv_times, n_risk, n_events,
surv_prob, surv_prob_se (None where statsmodels has NaN: the curve reached 0) and quantile(0.5) (None
when not reached). quantile compares its floating survival with 0.5 strictly; where the exact curve sits
on 0.5 that comparison can fall either way, so the median is also found with exact fractions, and a case
where the two differ keeps the exact one and says so in "note". LOGRANK.TEST: statsmodels.duration.survfunc.survdiff(time, status, group): chisq and
pvalue, or "#DIV/0!" where statsmodels raises on a singular variance (no event where two groups are at
risk), or None when the groups are fewer than two (see log_rank for a group never at risk).

Writes tests/engine/fixtures/survival-reference.json, which tests/engine/test_survivalReference.ts
compares the engine against.
Regenerate with:  uv run tests/tools/generate_survival_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
from fractions import Fraction
import random
from pathlib import Path

import numpy as np
from statsmodels.duration.survfunc import SurvfuncRight, survdiff

SEED = 20261212
CASES = 300
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "survival-reference.json"
LABELS = [[0, 1], [1, 2, 3], ["a", "b"], ["a", "b", "c", "d"]]


def finite_or_none(values):
    return [None if math.isnan(value) else float(value) for value in values]


def exact_median(fit):
    """The first event time where the exact product of (n - d) / n is below one half, or NaN."""
    survival = Fraction(1)
    for time, at_risk, deaths in zip(fit.surv_times, fit.n_risk, fit.n_events):
        survival *= Fraction(int(at_risk) - int(deaths), int(at_risk))
        if survival < Fraction(1, 2):
            return float(time)
    return math.nan


def same(a, b):
    return (math.isnan(a) and math.isnan(b)) or a == b


def kaplan_meier(durations, events):
    fit = SurvfuncRight(durations, events)
    median = exact_median(fit)
    note = None if same(median, float(fit.quantile(0.5))) else f"statsmodels' quantile(0.5) is {fit.quantile(0.5)}, from rounding on an exact 0.5"
    return {
        "times": [float(t) for t in fit.surv_times],
        "at_risk": [int(n) for n in fit.n_risk],
        "events": [int(d) for d in fit.n_events],
        "survival": [float(s) for s in fit.surv_prob],
        "std_err": finite_or_none(fit.surv_prob_se),
        "median": None if math.isnan(median) else float(median),
        **({"note": note} if note else {}),
    }


def informative(durations, events, groups):
    """The groups with a subject at risk at some event time where more than one subject is at risk."""
    times = sorted({t for t, e in zip(durations, events) if e})
    counted = [t for t in times if sum(d >= t for d in durations) > 1]
    return {g for t in counted for d, g in zip(durations, groups) if d >= t}


def survdiff_answer(durations, events, groups):
    if len(set(groups)) < 2:
        return "#DIV/0!"
    try:
        chisq, pvalue = survdiff(np.array(durations), np.array(events), np.array(groups, dtype=object))
    except np.linalg.LinAlgError:
        return "#DIV/0!"
    return [float(chisq), float(pvalue)]


def log_rank(durations, events, groups):
    """survdiff's answer, None for fewer than two groups. A group never at risk at a counted time makes
    statsmodels' covariance singular: it raises, or solves it from rounding, depending on whether that
    group sorts first. LOGRANK.TEST leaves such a group out, so the case asks survdiff about the other
    groups' subjects (their counted times are the same) and says so in a note."""
    if len(set(groups)) < 2:
        return None, None
    kept = informative(durations, events, groups)
    if kept == set(groups):
        return survdiff_answer(durations, events, groups), None
    rows = [(d, e, g) for d, e, g in zip(durations, events, groups) if g in kept]
    answer = survdiff_answer([r[0] for r in rows], [r[1] for r in rows], [r[2] for r in rows])
    whole = survdiff_answer(durations, events, groups)
    return answer, None if whole == answer else f"groups never at risk at a counted time left out: survdiff on all groups gives {whole}"


def durations_of(rng, size):
    if rng.random() < 0.2:
        return [round(rng.uniform(0, 20), 2) for _ in range(size)]
    top = rng.choice([3, 6, 12, 40])
    return [rng.randint(0, top) for _ in range(size)]


def case(rng):
    size = rng.choice([1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 40, 60])
    durations = durations_of(rng, size)
    rate = rng.choice([0.0, 0.3, 0.5, 0.7, 0.9, 1.0])
    events = [1 if rng.random() < rate else 0 for _ in range(size)]
    labels = rng.choice(LABELS)
    groups = [rng.choice(labels) for _ in range(size)]
    logrank, note = log_rank(durations, events, groups)
    each = {"durations": durations, "events": events, "groups": groups, "km": kaplan_meier(durations, events), "logrank": logrank}
    return {**each, "logrank_note": note} if note else each


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "statsmodels": "0.15.0", "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
