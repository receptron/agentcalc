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
# (values, λ, order, solved): pivots lost to rounding, one lost without a negative pivot (scipy's Cholesky fails where
# the engine's LDLᵀ keeps positive pivots), λ past scipy's 8/ε cut-over, and a large λ the band still solves; for
# that one the generator checks scipy did not fall back.
FIXED = [
    (np.ones(40), 1.0, 28, False),
    (np.ones(4), 1e16, 2, False),
    (1.0 + np.arange(80) % 2, 2.3e15, 2, False),
    (np.sin(np.arange(30.0)) * 10, 1e17, 2, False),
    (np.sin(np.arange(60.0)) * 10 + np.arange(60.0), 1e26, 2, False),
    (np.sin(np.arange(60.0)) * 10 + np.arange(60.0), 1e6, 2, True),
]
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "whittaker-reference.json"


def case(rng):
    order = int(rng.choice([1, 2, 2, 3, 4]))
    length = int(rng.integers(order + 1, 400))
    values = np.round(np.cumsum(rng.normal(0, 1, length)) + rng.normal(0, 0.5, length) * 5, 3) + 0.0
    lamb = float(rng.choice([0.0, 0.5, 10.0, 1600.0, 1e5]))
    return smoothed(values, lamb, order)


def smoothed(values, lamb, order, solved=False):
    # scipy warns where it falls back to the polynomial limit; that limit is the reference unless a solve is expected.
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always", UserWarning)
        smooth = whittaker_henderson(values, lamb=lamb, order=order).x
    assert not (solved and caught), f"scipy fell back at lamb={lamb}, order={order}"
    return {"values": values.tolist(), "lambda": lamb, "order": order, "smooth": smooth.tolist()}


def main():
    rng = np.random.default_rng(SEED)
    cases = [case(rng) for _ in range(CASES)] + [smoothed(*fixed) for fixed in FIXED]
    OUT.write_text(json.dumps({"cases": cases}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
