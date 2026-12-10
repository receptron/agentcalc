# /// script
# requires-python = ">=3.10"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2", "mpmath==1.3.0"]
# ///
"""Reference densities from scipy itself: scipy.stats.gaussian_kde(data, bw_method=..., weights=...)(x)
and its .factor, over samples drawn from a fixed seed (normal, two peaks, skewed with outliers, whole
numbers with ties, small and large magnitudes, blanks left out), bandwidths "scott", "silverman" and
numbers, with and without weights, at x across the data and in both tails; with each density also to 40
digits by mpmath from the same formula, so a disagreement with scipy can be judged against the truth.
scipy's refusals (one value, no spread, a single weighted point) are "#DIV/0!". A clustered sample far
from 0 shows scipy losing digits by scaling before subtracting, where the exact value decides.

Writes tests/engine/fixtures/kde-reference.json, which tests/engine/test_kdeReference.ts compares the
engine against.
Regenerate with:  uv run tests/tools/generate_kde_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import random
from pathlib import Path

import mpmath as mp
import numpy as np
from scipy.stats import gaussian_kde

SEED = 20261211
CASES = 120
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "kde-reference.json"
SCALES = [1, 1, 1, 1e-6, 1e8]
SHAPES = ["normal", "peaks", "skewed", "ties"]
mp.mp.dps = 40


def drawn_number(rng, shape):
    if shape == "normal":
        return rng.gauss(10, 3)
    if shape == "peaks":
        return rng.gauss(rng.choice([-4, 4]), 1)
    if shape == "skewed":
        return rng.lognormvariate(0, 1) * (25 if rng.random() < 0.05 else 1)
    return float(rng.randint(0, 6))


def exact_density(numbers, weights, factor, x):
    values = [mp.mpf(value) for value in numbers]
    total = mp.fsum(mp.mpf(weight) for weight in weights)
    shares = [mp.mpf(weight) / total for weight in weights]
    mean = mp.fsum(share * value for share, value in zip(shares, values))
    variance = mp.fsum(share * (value - mean) ** 2 for share, value in zip(shares, values)) / (1 - mp.fsum(share**2 for share in shares))
    scale = mp.sqrt(variance) * mp.mpf(factor)
    kernels = mp.fsum(share * mp.exp(-(((value - mp.mpf(x)) / scale) ** 2) / 2) for share, value in zip(shares, values))
    return float(kernels / (mp.sqrt(2 * mp.pi) * scale))


def drawn_case(rng):
    shape = rng.choice(SHAPES)
    scale = rng.choice(SCALES)
    numbers = [drawn_number(rng, shape) * scale for _ in range(rng.choice([2, 3, rng.randint(4, 40), rng.randint(40, 200)]))]
    values = [None if rng.random() < 0.1 else number for number in numbers]
    kept = [value for value in values if value is not None]
    weights = [round(rng.uniform(0, 5), 3) for _ in values] if rng.random() < 0.3 else None
    bandwidth = rng.choice(["scott", "silverman", round(rng.uniform(0.05, 2), 3)])
    low, high = (min(kept), max(kept)) if kept else (0.0, 1.0)
    spread = (high - low) or 1.0
    xs = [low + spread * rng.uniform(-1.5, 2.5) for _ in range(6)] + [rng.choice(kept)] if kept else [0.0]
    return {"shape": shape, "values": values, "weights": weights, "bandwidth": bandwidth, "x": xs}


def answered(case):
    pairs = [(value, 1.0 if case["weights"] is None else case["weights"][index]) for index, value in enumerate(case["values"]) if value is not None]
    numbers = [value for value, _ in pairs]
    weights = [weight for _, weight in pairs]
    try:
        kde = gaussian_kde(numbers, bw_method=case["bandwidth"], weights=None if case["weights"] is None else weights)
        densities = kde(np.array(case["x"], dtype=float))
    except (ValueError, np.linalg.LinAlgError):
        return {**case, "factor": "#DIV/0!", "expected": ["#DIV/0!" for _ in case["x"]], "exact": []}
    if not np.all(np.isfinite(densities)):
        return {**case, "factor": "#DIV/0!", "expected": ["#DIV/0!" for _ in case["x"]], "exact": []}
    exact = [exact_density(numbers, weights, kde.factor, x) for x in case["x"]]
    return {**case, "factor": float(kde.factor), "expected": [float(each) for each in densities], "exact": exact}


FIXED = [
    {"shape": "issue", "values": [1.0, 1.5, 2.0, 2.2, 3.1, 4.0, 4.4, 6.0], "weights": None, "bandwidth": "scott", "x": [0.0, 2.0, 4.0, 6.0]},
    {"shape": "issue", "values": [1.0, 1.5, 2.0, 2.2, 3.1, 4.0, 4.4, 6.0], "weights": None, "bandwidth": "silverman", "x": [0.0, 2.0, 4.0, 6.0]},
    {"shape": "clustered", "values": [1e8 + 0.1 * i for i in range(7)], "weights": None, "bandwidth": "scott", "x": [1e8 + 0.25, 1e8 + 0.5, 1e8 - 0.3]},
    {"shape": "one", "values": [3.0], "weights": None, "bandwidth": "scott", "x": [3.0]},
    {"shape": "constant", "values": [2.0, 2.0, 2.0], "weights": None, "bandwidth": "scott", "x": [2.0]},
    {"shape": "one weighted", "values": [1.0, 2.0, 3.0], "weights": [0.0, 0.0, 1.0], "bandwidth": "scott", "x": [2.0]},
]


def main():
    rng = random.Random(SEED)
    cases = [answered(case) for case in FIXED] + [answered(drawn_case(rng)) for _ in range(CASES)]
    payload = {"seed": SEED, "scipy": __import__("scipy").__version__, "cases": cases}
    OUT.write_text(json.dumps(payload) + "\n")


if __name__ == "__main__":
    main()
