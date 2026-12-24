# /// script
# requires-python = ">=3.11"
# dependencies = ["pyfixest==0.70.1", "pandas==3.1.2", "numpy==2.5.5"]
# ///
"""Reference answers for DID, over samples drawn from a fixed seed.

Difference in differences: pyfixest feols("y ~ treated*post + x1 + ..."), with vcov "iid" and {"CRV1": "g"}. Its rows
are stored in DID's order: Intercept (const), treated, post, treated:post, then the covariates.

Event study (common adoption): feols("y ~ treated + e_k... + te_k... + x1 + ..."), e_k the dummy of relative period k
and te_k treated times it, for every period k but -1, in order. Every sample fills every period with both groups, so
pyfixest drops no column.

Each row is tidy()'s Estimate, Std. Error, t value, Pr(>|t|), 2.5% and 97.5%.
Writes tests/engine/fixtures/did-reference.json, which tests/engine/test_didReference.ts compares the engine against.
Regenerate with:  uv run tests/tools/generate_did_reference.py && yarn format
"""

import json
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
import pyfixest as pf

SEED = 20261224
CASES = 24
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "did-reference.json"
COLUMNS = ["Estimate", "Std. Error", "t value", "Pr(>|t|)", "2.5%", "97.5%"]


def period_name(k):
    return f"m{-k}" if k < 0 else f"p{k}"


def drawn(rng, event_study):
    """A sample in which every treatment-period cell has rows, with labels for its clusters."""
    n = int(rng.integers(40, 160))
    width = int(rng.integers(0, 4))
    treated = rng.integers(0, 2, n)
    if event_study:
        periods = np.arange(-int(rng.integers(2, 5)), int(rng.integers(1, 4)))
        event_time = rng.choice(periods, n)
        cells = {(t, e) for t, e in zip(treated, event_time)}
        if len(cells) < 2 * len(periods):
            return drawn(rng, event_study)
        post = (event_time >= 0).astype(int)
    else:
        event_time = None
        post = rng.integers(0, 2, n)
        if len({(t, p) for t, p in zip(treated, post)}) < 4:
            return drawn(rng, event_study)
    xs = rng.normal(size=(n, width)) * rng.choice([0.1, 1, 10], width)
    groups = [f"g{g}" for g in rng.integers(0, int(rng.integers(2, 12)), n)]
    ys = 1 + treated + 0.5 * post + 2 * treated * post + xs.sum(axis=1) + rng.normal(size=n)
    return {"ys": ys, "treated": treated, "post": post, "xs": xs, "groups": groups, "event_time": event_time}


def frame(sample):
    data = {"y": sample["ys"], "treated": sample["treated"], "post": sample["post"], "g": sample["groups"]}
    data.update({f"x{j + 1}": sample["xs"][:, j] for j in range(sample["xs"].shape[1])})
    if sample["event_time"] is not None:
        for k in sorted(set(sample["event_time"]) - {-1}):
            dummy = (sample["event_time"] == k).astype(int)
            data[f"e_{period_name(k)}"] = dummy
            data[f"te_{period_name(k)}"] = dummy * sample["treated"]
    return pd.DataFrame(data)


def terms(sample):
    """pyfixest's names for DID's rows, in DID's order."""
    covariates = [f"x{j + 1}" for j in range(sample["xs"].shape[1])]
    if sample["event_time"] is None:
        return ["Intercept", "treated", "post", "treated:post", *covariates]
    periods = [period_name(k) for k in sorted(set(sample["event_time"]) - {-1})]
    return ["Intercept", "treated", *[f"e_{p}" for p in periods], *[f"te_{p}" for p in periods], *covariates]


def formula(sample):
    covariates = "".join(f" + x{j + 1}" for j in range(sample["xs"].shape[1]))
    if sample["event_time"] is None:
        return "y ~ treated*post" + covariates
    return "y ~ " + " + ".join(terms(sample)[1:])


def table(sample, vcov):
    fit = pf.feols(formula(sample), data=frame(sample), vcov=vcov)
    tidy = fit.tidy()
    assert set(tidy.index) == set(terms(sample)), "pyfixest dropped or renamed a column"
    return [[float(tidy.loc[name, column]) for column in COLUMNS] for name in terms(sample)]


def case(rng, event_study):
    sample = drawn(rng, event_study)
    return {
        "ys": sample["ys"].tolist(),
        "treated": sample["treated"].tolist(),
        "post": sample["post"].tolist(),
        "xs": sample["xs"].tolist(),
        "groups": sample["groups"],
        "event_time": None if sample["event_time"] is None else sample["event_time"].tolist(),
        "clusters": len(set(sample["groups"])),
        "iid": table(sample, "iid"),
        "cluster": table(sample, {"CRV1": "g"}),
    }


def main():
    warnings.simplefilter("ignore")
    rng = np.random.default_rng(SEED)
    cases = [case(rng, index % 2 == 1) for index in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "pyfixest": pf.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
