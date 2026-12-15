# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference values of I_x(a, b) (mpmath.betainc at 50 digits) for a tiny first shape a.

Writes tests/engine/fixtures/tiny-first-shape-beta-reference.json, which tests/engine/test_tinyShapeBeta.ts
compares the engine against. a is drawn down to the smallest doubles and up to the reach of the tiny-shape
expansion, b across the usual shapes, and x below the turning point (a + 1) / (a + b + 2), where the answer
is just below 1. The integral runs from 0, so nothing cancels in the reference. The draw is seeded, so the
values regenerate exactly (run `yarn format` afterwards for the committed layout).
Regenerate with:  uv run tests/tools/generate_tiny_first_shape_beta_reference.py
"""

import json
import random
from pathlib import Path

from mpmath import mp, mpf, betainc, log10

mp.dps = 50

SEED = 154
CASES = 200
SMALLEST_SHAPE_DECADE = -300
EXPANSION_REACH_DECADE = -7
SHAPE_DECADES = (-2, 3)
SMALLEST_X_DECADE = -300


def draw(rng):
    a = 10 ** rng.uniform(SMALLEST_SHAPE_DECADE, EXPANSION_REACH_DECADE)
    b = 10 ** rng.uniform(*SHAPE_DECADES)
    turn = (a + 1) / (a + b + 2)
    x = float(10 ** rng.uniform(SMALLEST_X_DECADE, float(log10(turn))))
    return a, b, x


def main():
    rng = random.Random(SEED)
    cases = []
    while len(cases) < CASES:
        a, b, x = draw(rng)
        if 0 < x < (a + 1) / (a + b + 2):
            value = betainc(mpf(a), mpf(b), 0, mpf(x), regularized=True)
            cases.append({"a": a, "b": b, "x": x, "value": mp.nstr(value, 25)})
    path = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "tiny-first-shape-beta-reference.json"
    path.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {path}")


if __name__ == "__main__":
    main()
