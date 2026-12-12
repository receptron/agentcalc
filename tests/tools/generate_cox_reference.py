# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for COXPH and COXPH.PREDICT.

COXPH: statsmodels' PHReg(durations, X, status=events, ties, strata).fit() (Newton-Raphson from zeros on
the partial likelihood): params, bse, the log partial likelihood, its value at β = 0 (model.loglike), and
the event count. Durations are rounded so that event times tie, to tell Breslow from Efron.

COXPH.PREDICT (single-stratum Breslow cases): predict(pred_type="hr") at new covariates, which is e^(x·β),
and the survival at each event time from baseline_cumulative_hazard, exp(−H₀(t)·e^(x·β)), where statsmodels'
H₀ at each event time is the sum of Breslow's increments before it.

Writes tests/engine/fixtures/cox-reference.json, which tests/engine/test_cox.ts compares the engine
against. Regenerate with:
    uv run tests/tools/generate_cox_reference.py && yarn format
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
from statsmodels.duration.hazard_regression import PHReg

SEED = 1594
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "cox-reference.json"
CASES = 30
DIGITS = 3


def finite(values) -> list:
    return [float(v) if np.isfinite(v) else None for v in np.ravel(values)]


def case(rng: random.Random) -> dict:
    n = rng.randint(20, 120)
    k = rng.randint(1, 3)
    ties = rng.choice(["breslow", "efron"])
    stratified = rng.random() < 0.3
    xs = [[round(rng.gauss(0, rng.choice([0.5, 1, 2])), DIGITS) for _ in range(k)] for _ in range(n)]
    beta = [rng.uniform(-0.8, 0.8) for _ in range(k)]
    step = rng.choice([0.1, 0.5, 1.0])
    durations = [round(round(rng.expovariate(np.exp(sum(b * x for b, x in zip(beta, row)))) / step) * step + step, DIGITS) for row in xs]
    events = [1 if rng.random() < 0.75 else 0 for _ in range(n)]
    events[0] = 1
    strata = [rng.choice(["a", "b"]) for _ in range(n)] if stratified else None
    codes = None if strata is None else np.array([0 if s == "a" else 1 for s in strata])
    model = PHReg(np.array(durations), np.array(xs), status=np.array(events, dtype=float), ties=ties, strata=codes)
    result = model.fit()
    reference = {
        "durations": durations,
        "events": events,
        "xs": xs,
        "ties": ties,
        "strata": strata,
        "params": finite(result.params),
        "bse": finite(result.bse),
        "llf": float(result.llf),
        "llnull": float(model.loglike(np.zeros(k))),
        "events_count": int(sum(events)),
    }
    if strata is None and ties == "breslow":
        points = [[round(rng.gauss(0, 1), DIGITS) for _ in range(k)] for _ in range(rng.randint(1, 3))]
        times, hazard, _ = result.baseline_cumulative_hazard[0]
        ratios = np.exp(np.array(points) @ result.params)
        reference["points"] = points
        reference["hazard_ratio"] = finite(ratios)
        reference["times"] = finite(times)
        reference["survival"] = [finite(np.exp(-np.asarray(hazard) * ratio)) for ratio in ratios]
    return reference


def main() -> None:
    rng = random.Random(SEED)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"cases": cases}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
