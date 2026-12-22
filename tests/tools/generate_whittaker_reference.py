# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["mpmath==1.3.0", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Reference answers for WHITTAKER: scipy.signal.whittaker_henderson with a given lamb and order over series drawn
from a fixed seed; and fixed ill-conditioned series. Those are answered by an 80-digit solve of (I + λDᵀD) x = y
where the engine solves (scipy's own solve can be wrong there by more than the tolerance, and differs between builds),
and by scipy's polynomial limit where the engine answers that limit: λ·ε past 8 (scipy's cut), or λ·4ᵖ past 2^64 (the
engine's; scipy is not bound to fall back there, so for each fixed series the generator checks scipy's answer against
numpy's least-squares polynomial of degree order − 1).

Writes tests/engine/fixtures/whittaker-reference.json, which tests/engine/test_whittakerReference.ts compares the
engine against.
Regenerate with:  uv run tests/tools/generate_whittaker_reference.py && yarn format
"""

import itertools
import json
import math
import warnings
from pathlib import Path

import mpmath as mp
import numpy as np
from scipy.signal import whittaker_henderson

SEED = 4022
CASES = 40
# (values, λ, order): a constant whose band loses pivots, scipy's Cholesky failing on a nonconstant series, its solve
# losing digits at high order and at a large λ, λ past scipy's 8/ε cut-over, a large λ that is well solved, and a
# nonpolynomial series at an order where λ·4ᵖ passes 2^64, and impulses at λ·4ᵖ = 1, where LDLᵀ factors the band.
FIXED = [
    (np.ones(40), 1.0, 28),
    (1.0 + np.arange(80) % 2, 2.3e15, 2),
    ((np.arange(40.0) ** 2) / 100 + np.sin(np.arange(40.0)), 1.0, 20),
    (1 + np.cos(2 * np.pi * np.arange(1000) / 1000), 1e11, 4),
    (np.sin(np.arange(30.0)) * 10, 1e17, 2),
    (np.sin(np.arange(60.0)) * 10 + np.arange(60.0), 1e26, 2),
    (np.sin(np.arange(60.0)) * 10 + np.arange(60.0), 1e6, 2),
    (np.sin(np.arange(100.0)) + np.arange(100.0) / 10, 1e10, 16),
    (np.eye(1, 30, 15)[0], 1 / 64, 3),
    (np.eye(1, 30, 15)[0], 1 / 4, 1),
]
# How closely scipy's limit must match numpy's polynomial fit, relative to the largest value.
LIMIT_CHECK = 1e-9
# scipy answers the polynomial limit once λ·ε passes this.
SWAMPED_IDENTITY = 8
# Past this log₂(λ·4ᵖ) the engine answers the limit; for the fixed series here scipy's Cholesky fails there too.
LOST_DIGITS_LOG2 = 64
mp.mp.dps = 80
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "whittaker-reference.json"


def case(rng):
    order = int(rng.choice([1, 2, 2, 3, 4]))
    length = int(rng.integers(order + 1, 400))
    values = np.round(np.cumsum(rng.normal(0, 1, length)) + rng.normal(0, 0.5, length) * 5, 3) + 0.0
    lamb = float(rng.choice([0.0, 0.5, 10.0, 1600.0, 1e5]))
    return smoothed(values, lamb, order)


def smoothed(values, lamb, order):
    with warnings.catch_warnings():
        # scipy warns where it falls back to the polynomial limit; past the cut-over that limit is the reference.
        warnings.simplefilter("ignore", UserWarning)
        smooth = whittaker_henderson(values, lamb=lamb, order=order).x
    return {"values": values.tolist(), "lambda": lamb, "order": order, "smooth": smooth.tolist()}


def band_entries(n, lamb, order):
    weights = [(-1) ** (order - m) * math.comb(order, m) for m in range(order + 1)]
    entries = {(i, i): mp.mpf(1) for i in range(n)}
    for r in range(n - order):
        for a, b in itertools.product(range(order + 1), repeat=2):
            entries[(r + a, r + b)] = entries.get((r + a, r + b), mp.mpf(0)) + mp.mpf(lamb) * weights[a] * weights[b]
    return entries


def exact_smooth(values, lamb, order):
    """(I + λDᵀD) x = y by banded LDLᵀ at 80 digits."""
    n = len(values)
    entries = band_entries(n, lamb, order)
    lower, diagonal = {}, []
    for i in range(n):
        for j in range(max(0, i - order), i + 1):
            carried = sum(lower[(i, k)] * lower[(j, k)] * diagonal[k] for k in range(max(0, i - order), j))
            if i == j:
                diagonal.append(entries[(i, i)] - carried)
            else:
                lower[(i, j)] = (entries.get((i, j), mp.mpf(0)) - carried) / diagonal[j]
    forward = []
    for i in range(n):
        forward.append(mp.mpf(values[i]) - sum(lower[(i, k)] * forward[k] for k in range(max(0, i - order), i)))
    x = [mp.mpf(0)] * n
    for i in reversed(range(n)):
        x[i] = forward[i] / diagonal[i] - sum(lower[(k, i)] * x[k] for k in range(i + 1, min(n, i + order + 1)))
    return {"values": values.tolist(), "lambda": lamb, "order": order, "smooth": [float(v) for v in x]}


def fixed_case(values, lamb, order):
    limit = lamb * np.finfo(np.float64).eps > SWAMPED_IDENTITY or lamb > 2.0 ** (LOST_DIGITS_LOG2 - 2 * order)
    if not limit:
        return exact_smooth(values, lamb, order)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", UserWarning)
        smooth = whittaker_henderson(values, lamb=lamb, order=order).x
    points = np.arange(len(values))
    fit = np.polynomial.Polynomial.fit(points, values, order - 1)(points)
    scale = max(1.0, float(np.max(np.abs(values))))
    assert np.max(np.abs(smooth - fit)) <= LIMIT_CHECK * scale, f"scipy's lamb={lamb}, order={order} is not the polynomial limit"
    return {"values": values.tolist(), "lambda": lamb, "order": order, "smooth": smooth.tolist()}


def main():
    rng = np.random.default_rng(SEED)
    cases = [case(rng) for _ in range(CASES)] + [fixed_case(*fixed) for fixed in FIXED]
    OUT.write_text(json.dumps({"cases": cases}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
