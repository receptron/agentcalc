# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference values of I_x(a, b) (mpmath.betainc at 50 digits) for a tiny first shape a.

Writes tests/engine/fixtures/tiny-first-shape-beta-reference.json, which tests/engine/test_tinyShapeBeta.ts
compares the engine against. a is drawn down to the smallest doubles and on past the reach of the tiny-shape
expansion, where the usual evaluation takes over, b across the usual shapes, and x below the turning point (a + 1) / (a + b + 2), where the answer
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
PAST_EXPANSION_REACH_DECADE = -4
# Fixed cases: the issue's, and one just past the reach that a wider reach answered less accurately.
FIXED = [(1e-300, 2.0, 1e-300), (1.63e-5, 8.0, 0.075)]
SHAPE_DECADES = (-2, 3)
SMALLEST_X_DECADE = -300


def draw(rng):
    a = 10 ** rng.uniform(SMALLEST_SHAPE_DECADE, PAST_EXPANSION_REACH_DECADE)
    b = 10 ** rng.uniform(*SHAPE_DECADES)
    turn = (a + 1) / (a + b + 2)
    x = float(10 ** rng.uniform(SMALLEST_X_DECADE, float(log10(turn))))
    return a, b, x


def main():
    rng = random.Random(SEED)
    drawn = []
    while len(drawn) < CASES:
        a, b, x = draw(rng)
        if 0 < x < (a + 1) / (a + b + 2):
            drawn.append((a, b, x))
    cases = [{"a": a, "b": b, "x": x, "value": mp.nstr(betainc(mpf(a), mpf(b), 0, mpf(x), regularized=True), 25)} for a, b, x in FIXED + drawn]
    path = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "tiny-first-shape-beta-reference.json"
    path.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {path}")


if __name__ == "__main__":
    main()
