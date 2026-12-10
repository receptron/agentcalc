# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "mpmath==1.3.0"]
# ///
"""Reference values of the noncentral t CDF, from scipy.special.nctdtr, and from mpmath for large
noncentralities, where nctdtr loses digits (at t = δ = 1e5, ν = 10 it is off in the sixth decimal).

Writes tests/engine/fixtures/noncentral-t-reference.json, which tests/engine/test_noncentralT.ts
compares noncentral-t-math.ts against. Each case is [t, df, noncentrality, P(T <= t)] over generated
degrees of freedom (small, fractional and large), noncentralities of either sign, and t around the
noncentrality, near 0 and at common critical values. A case scipy answers nan for is left out. The
mpmath cases integrate Φ(−δ) + ∫ φ(z) Q(ν/2, ν (z + δ)² / (2t²)) dz at 30 digits over a grid of
large |δ|.

Regenerate with:  uv run tests/tools/generate_noncentral_t_reference.py
"""

import json
import math
import random
from pathlib import Path

import mpmath as mp
from scipy import special

SEED = 1403
CASES = 400
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "noncentral-t-reference.json"

rng = random.Random(SEED)


def case():
    df = rng.choice([1, 2, 3, 5, 10, 30, 100, 1000, 20000, rng.uniform(0.5, 500)])
    noncentrality = rng.choice([0, 0.5, -1, 2.8, rng.uniform(-10, 40)])
    t = rng.choice([noncentrality + rng.gauss(0, 3), rng.uniform(-5, 5), 1.96, -1.96, 0])
    return [t, df, noncentrality, float(special.nctdtr(df, noncentrality, t))]


mp.mp.dps = 30
LARGE_DELTAS = [150, 1000, 100000, -1000]
LARGE_DFS = [1, 10, 1000]
Z_REACH = 40


def precise_cdf(t, df, delta):
    """P(T <= t) by the integral over the normal part, for t > 0, or by the mirror."""
    if t < 0:
        return 1 - precise_cdf(-t, df, -delta)
    t, df, delta = mp.mpf(t), mp.mpf(df), mp.mpf(delta)
    low = max(-delta, mp.mpf(-Z_REACH))
    if low >= Z_REACH:
        return mp.ncdf(-delta)
    middle, width = t - delta, t * mp.sqrt(2 / df)
    inside = [middle + k * width for k in (-8, -4, -2, -1, 0, 1, 2, 4, 8)] + [-8, -4, -2, 0, 2, 4, 8]
    points = sorted({low, mp.mpf(Z_REACH), *(z for z in inside if low < z < Z_REACH)})
    above = lambda z: mp.npdf(z) * mp.gammainc(df / 2, df / 2 * ((z + delta) / t) ** 2, mp.inf, regularized=True)
    return mp.ncdf(-delta) + mp.quad(above, points)


def large_cases():
    grid = [(t, df, delta) for delta in LARGE_DELTAS for df in LARGE_DFS for t in (2, 0.9 * abs(delta), abs(delta), -2)]
    return [[t, df, delta, float(precise_cdf(t, df, delta))] for t, df, delta in grid]


def main():
    cases = [each for each in (case() for _ in range(CASES)) if math.isfinite(each[3])] + large_cases()
    lines = ",\n".join(f"  {json.dumps(each)}" for each in cases)
    OUT.write_text(f'{{"scipy": "1.18.1", "mpmath": "1.3.0", "seed": {SEED}, "cases": [\n{lines}\n]}}\n')


main()
