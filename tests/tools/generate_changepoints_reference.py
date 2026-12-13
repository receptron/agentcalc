# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "ruptures==1.1.10"]
# ///
"""Expected values for CHANGEPOINTS, from ruptures 1.1.10.

Each case runs Pelt(model="l2", min_size, jump=1).fit(x).predict(pen=…), or Binseg / Dynp(model="l2", min_size, jump=1)
.fit(x).predict(n_bkps=…), and records the breakpoints (n included, as ruptures gives them) and the L2 cost of the
segmentation, cost.sum_of_costs(bkps). Run: uv run tests/tools/generate_changepoints_reference.py
"""

import json
import pathlib

import numpy as np
import ruptures as rpt

SEED = 1666
OUT = pathlib.Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "changepoints-reference.json"

# (segment lengths, noise sd, offset)
SIGNALS = [
    ([30, 40, 30], 1.0, 0.0),
    ([50, 50], 0.5, 100.0),
    ([20, 15, 25, 10, 30], 2.0, -5.0),
    ([60, 60, 80], 3.0, 1.0e3),
    ([7, 9, 5, 11], 0.3, 0.0),
    ([200, 150, 250, 100, 300], 1.5, 20.0),
    ([12], 1.0, 0.0),
]

# (method, penalty or count, min_size)
SEARCHES = [
    ("pelt", 10.0, 2),
    ("pelt", 3.0, 5),
    ("pelt", 1.0, 1),
    ("pelt", 50.0, 3),
    ("binseg", 1, 2),
    ("binseg", 4, 3),
    ("binseg", 6, 1),
    ("dynp", 2, 2),
    ("dynp", 4, 4),
    ("dynp", 5, 1),
]

# Piecewise-constant whole numbers: segment costs are exact, so ties between gains are exact too.
STEPS = [5, 5, 5, 8, 8, 8, 8, 2, 2, 2, 2, 2, 7, 7]


def signal(rng, lengths, sd, offset):
    means = rng.normal(0.0, 4.0, len(lengths))
    return np.concatenate([offset + m + rng.normal(0.0, sd, k) for m, k in zip(means, lengths)])


def detector(method, min_size):
    kinds = {"pelt": rpt.Pelt, "binseg": rpt.Binseg, "dynp": rpt.Dynp}
    return kinds[method](model="l2", min_size=min_size, jump=1)


def run(x, method, amount, min_size):
    algo = detector(method, min_size).fit(x)
    try:
        bkps = algo.predict(pen=amount) if method == "pelt" else algo.predict(n_bkps=amount)
    except rpt.exceptions.BadSegmentationParameters:
        return None
    return {"breakpoints": [int(b) for b in bkps], "cost": float(algo.cost.sum_of_costs(bkps))}


def case(x, method, amount, min_size):
    found = run(x, method, amount, min_size)
    if found is None:
        return None
    return {"values": x.tolist(), "method": method, "amount": amount, "minSize": min_size, **found}


def main():
    rng = np.random.default_rng(SEED)
    series = [signal(rng, *spec) for spec in SIGNALS] + [np.array(STEPS, dtype=float)]
    cases = [case(x, *search) for x in series for search in SEARCHES]
    cases = [c for c in cases if c is not None and (c["method"] != "dynp" or len(c["values"]) <= 300)]
    meta = {"ruptures": rpt.__version__, "numpy": np.__version__, "seed": SEED}
    OUT.write_text(json.dumps({"meta": meta, "cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
