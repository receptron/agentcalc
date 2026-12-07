# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference values of K_n(x) (mpmath.besselk at 50 digits) for BESSELK.

Writes tests/engine/fixtures/besselk-reference.json, which tests/engine/test_besselKReference.ts
compares the engine against. The x values are drawn around the switch from K's series to its
integral and across the large-x range up to where K_n underflows, the orders are those K0 and K1
climb to through the recurrence. The draw is seeded, so the file regenerates byte for byte.
Regenerate with:  uv run tests/tools/generate_besselk_reference.py
"""

import json
import random
from pathlib import Path

from mpmath import mp, mpf, besselk

mp.dps = 50

SEED = 909
ORDERS = [0, 1, 2, 3, 5, 10, 30, 100, 500]
CASES_PER_REGION = 60
# Doubles below this are subnormal; their relative error says nothing about the method.
SMALLEST_NORMAL = 2.2250738585072014e-308


def regions(rng):
    yield [rng.uniform(1.0, 3.0) for _ in range(CASES_PER_REGION)]
    yield [rng.uniform(2.0, 40.0) for _ in range(CASES_PER_REGION)]
    yield [10 ** rng.uniform(0.3, 2.84) for _ in range(CASES_PER_REGION)]


def main():
    rng = random.Random(SEED)
    cases = []
    for xs in regions(rng):
        for x in xs:
            n = rng.choice(ORDERS)
            value = besselk(n, mpf(x))
            if SMALLEST_NORMAL <= value < mpf("1.7976931348623157e308"):
                cases.append({"x": x, "n": n, "value": mp.nstr(value, 25)})
    path = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "besselk-reference.json"
    path.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {path}")


main()
