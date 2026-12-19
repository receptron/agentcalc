# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference values for the standard normal quantile where it is refined on Φ − p in double-double.

Writes tests/engine/fixtures/normal-quantile-nearest-reference.json:
  - "quantile": for p drawn from a fixed seed over [1e-5, 1 − 1e-5] (log-uniform towards each end, uniform across),
    plus the band's edges and the probabilities of #311, z = √2·erfinv(2p − 1) at the double p, rounded to a double.
    tests/engine/test_normalQuantileNearest.ts asks normalQuantile for exactly that double.
  - "excess": for z over [−4.5, 4.5], p the double nearest Φ(z) and a neighbour of it, Φ(z) − p rounded to a double.
Each value is repr(float(x)), the shortest literal that reads back as the double.
Regenerate with:  uv run tests/tools/generate_normal_quantile_nearest_reference.py && yarn prettier --write tests/engine/fixtures/normal-quantile-nearest-reference.json
"""

import json
import random
from pathlib import Path

from mpmath import mp, mpf, erfinv, ncdf, sqrt

mp.dps = 60
SEED = 311
LOWEST = 1e-5
SERIES_REACH = 4.5
TAIL_DRAWS = 400
UNIFORM_DRAWS = 300
EXCESS_DRAWS = 200
# Probabilities #311 reported, and the edges of the engine's bands.
NAMED_PS = [0.04315, 0.025, 0.05, 0.1, 0.2, LOWEST, 0.02425, 0.25, 0.5, 0.75, 0.97575, 1 - LOWEST]


def quantile(p):
    return float(sqrt(2) * erfinv(2 * mpf(p) - 1))


def drawn_ps(rng):
    lower = [10 ** rng.uniform(-5, -0.302) for _ in range(TAIL_DRAWS)]
    upper = [1 - 10 ** rng.uniform(-5, -0.302) for _ in range(TAIL_DRAWS)]
    across = [rng.uniform(LOWEST, 1 - LOWEST) for _ in range(UNIFORM_DRAWS)]
    return NAMED_PS + lower + upper + across


def excess_cases(rng):
    cases = []
    for _ in range(EXCESS_DRAWS):
        z = rng.uniform(-SERIES_REACH, SERIES_REACH)
        nearest = float(ncdf(mpf(z)))
        for p in (nearest, nearest * (1 + 2**-40)):
            cases.append({"z": z, "p": p, "excess": float(ncdf(mpf(z)) - mpf(p))})
    return cases


def main():
    rng = random.Random(SEED)
    out = {"quantile": [{"p": p, "z": quantile(p)} for p in drawn_ps(rng)], "excess": excess_cases(rng)}
    target = Path(__file__).resolve().parent.parent / "engine" / "fixtures" / "normal-quantile-nearest-reference.json"
    target.write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    print(f"wrote {target}: quantile {len(out['quantile'])}, excess {len(out['excess'])}")


if __name__ == "__main__":
    main()
