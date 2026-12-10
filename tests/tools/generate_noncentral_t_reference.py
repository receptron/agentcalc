# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference values of the noncentral t CDF, from scipy.special.nctdtr.

Writes tests/engine/fixtures/noncentral-t-reference.json, which tests/engine/test_noncentralT.ts
compares noncentral-t-math.ts against. Each case is [t, df, noncentrality, P(T <= t)] over generated
degrees of freedom (small, fractional and large), noncentralities of either sign, and t around the
noncentrality, near 0 and at common critical values. A case scipy answers nan for is left out.

Regenerate with:  uv run tests/tools/generate_noncentral_t_reference.py
"""

import json
import math
import random
from pathlib import Path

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


def main():
    cases = [each for each in (case() for _ in range(CASES)) if math.isfinite(each[3])]
    lines = ",\n".join(f"  {json.dumps(each)}" for each in cases)
    OUT.write_text(f'{{"scipy": "1.18.1", "seed": {SEED}, "cases": [\n{lines}\n]}}\n')


main()
