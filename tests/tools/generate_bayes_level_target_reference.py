# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""BAYES.NORMAL's t critical value below the search's cap, from the exact level (#318).

Writes tests/engine/fixtures/bayes-normal-level-target-reference.json for tests/engine/test_bayesLevelTarget.ts. Each case
is a level and a doubled degrees of freedom ν with the t ≥ 0 where P(|T| > t) = 1 − level, found at 300 bits or more (more for a tiny level or ν, extra_bits) by bisecting
ln t on the mass ½·I_x(½, ν/2) = level/2. The cases: at tiny ν, levels a fraction of the one whose t is the cap (where
the rounded tail (1 − level)/2 lost the most); at ordinary ν, levels whose 1 − level rounds (tiny ones, and ones below ½);
and EDGE_CASES.
Regenerate with:  MPLBACKEND=Agg uv run --with mpmath==1.3.0 python -I tests/tools/generate_bayes_level_target_reference.py
"""

import json
import math
import random
from pathlib import Path

import mpmath as mp

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "bayes-normal-level-target-reference.json"
PRECISION_BITS = 300
mp.mp.prec = PRECISION_BITS
HALF = mp.mpf(1) / 2
CAP = mp.mpf(2) ** 1023
SEED = 318
TINY_DFS = [1e-4, 1e-5, 1e-6, 1e-8, 1e-10, 1e-13]
SWITCH_FRACTIONS = [0.7, 0.2]
ORDINARY_DRAWS = 24
BISECTION_STEPS = 400
LOG_T_RANGE = (-800, 709.78)
# Tiny levels (level, ν): ones whose (1 − level)/2 rounds to ½, and subnormal ones whose half rounds, at a ν where t is normal.
EDGE_CASES = [
    (1e-300, 1.0),
    (1e-55, 1.0),
    (5e-324, 1e-40),
    (1.5e-323, 1e-40),
    (1e-20, 1e-12),
    # Past the linear range with (1 − level)/2 rounding to ½, answered by tinyFreedomCritical.
    (1e-200, 1e-200),
    (1e-88, 1e-80),
    # A ν whose inverse overflows.
    (5e-324, 1e-310),
    # A subnormal level answered by linearCritical (ν above tinyFreedomCritical's), whose half would round.
    (4.940657e-317, 1e-18),
    # Tiny ν where the mass is (ν/2)·asinh(t/√ν), past the linear range; and a subnormal level outside it.
    (3e-298, 1e-300),
    (1.5e-298, 1e-300),
    (4.9406565e-316, 1e-307),
]


def mass(t, nu):
    """P(0 < T < t) at ν: ½·I_x(½, ν/2), x = t²/(ν + t²), through the tail where x passes ½."""
    y = nu / (nu + t * t)
    if y < HALF:
        return HALF - HALF * mp.betainc(nu / 2, HALF, 0, y, regularized=True)
    return HALF * mp.betainc(HALF, nu / 2, 0, t * t / (nu + t * t), regularized=True)


def critical(level, nu):
    low, high = mp.mpf(LOG_T_RANGE[0]), mp.mpf(LOG_T_RANGE[1])
    target = mp.mpf(level) / 2
    for _ in range(BISECTION_STEPS):
        middle = (low + high) / 2
        low, high = (middle, high) if mass(mp.exp(middle), nu) < target else (low, middle)
    return mp.exp((low + high) / 2)


def extra_bits(level, nu):
    """Bits the mass loses where it is ½ less a tail near ½: about those of the smaller of the level and ν, twice over."""
    return 2 * max(0, int(-math.log2(min(level, nu))))


def case(level, nu):
    with mp.workprec(PRECISION_BITS + extra_bits(level, nu)):
        return {"level": level, "df": nu, "t": float(critical(level, mp.mpf(nu)))}


def tiny_df_cases():
    return [case(float(2 * mass(CAP, mp.mpf(nu)) * mp.mpf(f)), nu) for nu in TINY_DFS for f in SWITCH_FRACTIONS]


def ordinary_cases(rng):
    draws = [(10 ** rng.uniform(-17, -1), 10 ** rng.uniform(-2, 6)) for _ in range(ORDINARY_DRAWS // 2)]
    draws += [(rng.uniform(0, 0.5), 10 ** rng.uniform(-2, 6)) for _ in range(ORDINARY_DRAWS // 2)]
    return [case(level, nu) for level, nu in draws]


def main():
    cases = tiny_df_cases() + ordinary_cases(random.Random(SEED)) + [case(level, nu) for level, nu in EDGE_CASES]
    OUT.write_text(json.dumps({"cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
