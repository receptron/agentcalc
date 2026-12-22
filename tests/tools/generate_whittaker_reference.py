# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Reference answers for WHITTAKER: scipy.signal.whittaker_henderson with a given lamb and order over series drawn
from a fixed seed, and over fixed series where scipy answers its polynomial limit or λ is large.

Writes tests/engine/fixtures/whittaker-reference.json, which tests/engine/test_whittakerReference.ts compares the
engine against.
Regenerate with:  uv run tests/tools/generate_whittaker_reference.py && yarn format
"""

import json
import warnings
from pathlib import Path

import numpy as np
from scipy.signal import whittaker_henderson

SEED = 4022
CASES = 40
# (values, λ, order): pivots lost to rounding, so scipy answers its polynomial limit; λ past its 8/ε cut-over; and
# a large λ at order 3 whose band is still solved.
FIXED = [
    (np.ones(40), 1.0, 28),
    (np.ones(4), 1e16, 2),
    (np.sin(np.arange(30.0)) * 10, 1e17, 2),
    (np.sin(np.arange(60.0)) * 10 + np.arange(60.0), 1e26, 2),
    (np.cos(np.arange(25.0)) + np.arange(25.0), 1e16, 3),
]
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "whittaker-reference.json"


def case(rng):
    order = int(rng.choice([1, 2, 2, 3, 4]))
    length = int(rng.integers(order + 1, 400))
    values = np.round(np.cumsum(rng.normal(0, 1, length)) + rng.normal(0, 0.5, length) * 5, 3) + 0.0
    lamb = float(rng.choice([0.0, 0.5, 10.0, 1600.0, 1e5]))
    return smoothed(values, lamb, order)


def smoothed(values, lamb, order):
    with warnings.catch_warnings():
        # scipy warns where it falls back to the polynomial limit; that limit is the reference.
        warnings.simplefilter("ignore", UserWarning)
        smooth = whittaker_henderson(values, lamb=lamb, order=order).x
    return {"values": values.tolist(), "lambda": lamb, "order": order, "smooth": smooth.tolist()}


def main():
    rng = np.random.default_rng(SEED)
    cases = [case(rng) for _ in range(CASES)] + [smoothed(values, lamb, order) for values, lamb, order in FIXED]
    OUT.write_text(json.dumps({"cases": cases}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
