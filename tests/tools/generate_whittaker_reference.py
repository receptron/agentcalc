# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Reference answers for WHITTAKER: scipy.signal.whittaker_henderson with a given lamb and order over series drawn
from a fixed seed.

Writes tests/engine/fixtures/whittaker-reference.json, which tests/engine/test_whittakerReference.ts compares the
engine against.
Regenerate with:  uv run tests/tools/generate_whittaker_reference.py && yarn format
"""

import json
from pathlib import Path

import numpy as np
from scipy.signal import whittaker_henderson

SEED = 4022
CASES = 40
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "whittaker-reference.json"


def case(rng):
    order = int(rng.choice([1, 2, 2, 3, 4]))
    length = int(rng.integers(order + 1, 400))
    values = np.round(np.cumsum(rng.normal(0, 1, length)) + rng.normal(0, 0.5, length) * 5, 3) + 0.0
    lamb = float(rng.choice([0.0, 0.5, 10.0, 1600.0, 1e5]))
    smooth = whittaker_henderson(values, lamb=lamb, order=order).x
    return {"values": values.tolist(), "lambda": lamb, "order": order, "smooth": smooth.tolist()}


def main():
    rng = np.random.default_rng(SEED)
    OUT.write_text(json.dumps({"cases": [case(rng) for _ in range(CASES)]}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
