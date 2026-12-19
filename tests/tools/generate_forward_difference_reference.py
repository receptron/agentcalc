# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""The gradient scipy 1.18.1's SLSQP takes: approx_derivative's "2-point" with the absolute step eps = sqrt(machine
epsilon), fitted to the bounds.

Writes tests/engine/fixtures/forward-difference-reference.json, which tests/engine/test_forwardDifference.ts reads.
Each case is a point (scales from 1E-12 to 1E20, either sign, some where sqrt(eps) rounds away), bounds (none, one
side, both, at or just beside the point, narrower than the step) and the gradient of a fixed smooth f there.
Regenerate with:  uv run tests/tools/generate_forward_difference_reference.py [--seed N]
"""

import argparse
import json
from pathlib import Path

import numpy as np
from scipy.optimize._numdiff import approx_derivative

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "forward-difference-reference.json"
DEFAULT_SEED = 1727
CASES = 80
STEP = float(np.sqrt(np.finfo(float).eps))
SCALE_DECADES = (-12, 20)
ROOM_DECADES = (-12, 2)


def f(x):
    """A smooth f whose terms differ in size and curvature, by plain products and sums in coordinate order, so the
    engine's copy rounds alike to the bit."""
    total = 0.0
    for v in x.tolist():
        total = total + (3.0 * v + 5e-4 * (v * v) + 1e-9 * (v * v * v))
    return total


def side(rng, x, toward):
    kind = rng.integers(0, 4)
    if kind == 0:
        return toward * np.inf
    if kind == 1:
        return x
    return x + toward * 10.0 ** rng.uniform(*ROOM_DECADES)


def point(rng):
    size = int(rng.integers(1, 4))
    x = np.array([rng.choice([-1.0, 1.0]) * 10.0 ** rng.uniform(*SCALE_DECADES) for _ in range(size)])
    if rng.uniform() < 0.2:
        x[0] = 0.0
    lower = np.array([side(rng, v, -1) if rng.uniform() < 0.6 else -np.inf for v in x])
    upper = np.array([side(rng, v, 1) if rng.uniform() < 0.6 else np.inf for v in x])
    return x, lower, upper


def literal(values):
    return [None if not np.isfinite(v) else float(v) for v in values]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
    seed = parser.parse_args().seed
    print(f"seed {seed}")
    rng = np.random.default_rng(seed)
    cases = []
    while len(cases) < CASES:
        x, lower, upper = point(rng)
        # A coordinate pinned by equal bounds has no room for any step; scipy divides by zero there.
        if np.any(lower == upper):
            continue
        gradient = approx_derivative(f, x, method="2-point", abs_step=STEP, bounds=(lower, upper))
        cases.append({
            "x": x.tolist(),
            "lower": literal(lower),
            "upper": literal(upper),
            "value": f(x),
            "gradient": gradient.tolist(),
        })
    OUT.write_text(json.dumps({"scipy": "1.18.1", "seed": seed, "cases": cases}, indent=2) + "\n")
    print(f"{len(cases)} cases")


if __name__ == "__main__":
    main()
