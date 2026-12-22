# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["inequality==1.2.0", "numpy==2.5.5", "pandas==3.1.2"]
# ///
"""Reference answers for GINI, LORENZ, HHI, THEIL.INDEX, ABC.CLASS and RLE over series drawn from a fixed seed.

- GINI: PySAL inequality's Gini (equal to R ineq's uncorrected Gini); with weights, R reldist's gini formula
  (the Lorenz curve's steps) written out here, since no Python package carries it.
- LORENZ: R ineq's Lc written out (p and L from 0, values smallest first).
- HHI: the sum of squared shares, the DOJ's definition.
- THEIL.INDEX: PySAL's Theil for T (it puts the smallest normal double in place of a zero, which matches the
  engine's limit 0·ln 0 = 0 here since no drawn value is near that size); the mean log deviation ln(mu/x) written out for L.
- ABC.CLASS: the usual pandas recipe, sorted largest first (stable), cumulative share up to and including the
  value, the first class whose cut it does not pass.
- RLE: itertools.groupby over the values (numbers and lower-case text, so case does not matter).

Writes tests/engine/fixtures/concentration-reference.json, which tests/engine/test_concentrationReference.ts
compares the engine against.
Regenerate with:  uv run tests/tools/generate_concentration_reference.py && yarn format
"""

import itertools
import json
import math
import random
from pathlib import Path

import numpy as np
import pandas as pd
from inequality.gini import Gini
from inequality.theil import Theil

SEED = 20261222
CASES = 60
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "concentration-reference.json"
DEFAULT_CUTS = [0.8, 0.95]


def weighted_gini(x, w):
    order = np.argsort(x, kind="stable")
    xs, ws = np.asarray(x)[order], np.asarray(w)[order] / np.sum(w)
    p = np.cumsum(ws)
    nu = np.cumsum(ws * xs)
    nu = nu / nu[-1]
    return float(np.sum(nu[1:] * p[:-1]) - np.sum(nu[:-1] * p[1:]))


def lorenz(x):
    xs = np.sort(x)
    n = len(xs)
    return [[0.0, 0.0]] + [[(i + 1) / n, float(c / xs.sum())] for i, c in enumerate(np.cumsum(xs))]


def mld(x):
    mean = np.mean(x)
    return float(np.mean(np.log(mean / np.asarray(x))))


def abc(x, cuts):
    frame = pd.DataFrame({"value": x}).sort_values("value", ascending=False, kind="stable")
    share = frame["value"].cumsum() / frame["value"].sum()
    frame["cls"] = [chr(ord("A") + sum(1 for cut in cuts if s > cut)) for s in share]
    return frame.sort_index()["cls"].tolist()


def draw(rng):
    n = rng.randint(1, 40)
    kind = rng.random()
    if kind < 0.3:
        return [rng.randint(0, 20) for _ in range(n)]
    if kind < 0.6:
        return [round(rng.lognormvariate(3, 1), 2) for _ in range(n)]
    return [round(rng.uniform(0, 100), 1) for _ in range(n)]


def case(rng):
    x = draw(rng)
    while sum(x) == 0:
        x = draw(rng)
    w = [rng.choice([1, 2, 3, 0.5]) for _ in x]
    cuts = DEFAULT_CUTS if rng.random() < 0.5 else sorted(rng.sample([0.5, 0.6, 0.7, 0.75, 0.85, 0.9, 0.99], rng.randint(1, 3)))
    arr = np.asarray(x, dtype=float)
    shares = [round(v, 1) for v in (100 * arr / arr.sum())]
    runs_source = [rng.choice([1, 2, "a", "b"]) for _ in range(rng.randint(1, 30))]
    runs = [[key, len(list(group))] for key, group in itertools.groupby(runs_source)]
    return {
        "values": x,
        "weights": w,
        "cuts": cuts,
        "gini": float(Gini(arr).g) if len(x) > 1 else 0.0,
        "weighted_gini": weighted_gini(x, w),
        "lorenz": lorenz(arr),
        "shares": shares,
        "hhi": float(np.sum(np.square(shares))),
        "theil": float(Theil(arr).T),
        "mld": None if min(x) == 0 else mld(x),
        "abc": abc(x, cuts),
        "runs_source": runs_source,
        "runs": runs,
    }


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    assert all(math.isfinite(c["gini"]) for c in cases)
    OUT.write_text(json.dumps({"cases": cases}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
