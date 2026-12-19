# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference values for the standard normal quantile where it is refined on Φ − p in double-double.

Writes tests/engine/fixtures/normal-quantile-nearest-reference.json:
  - "quantile": for p drawn from a fixed seed over [1e-5, 1 − 1e-5] (log-uniform towards each end, uniform across),
    plus the band's edges and the probabilities of #311, z = √2·erfinv(2p − 1) at the double p, rounded to a double.
    tests/engine/test_normalQuantileNearest.ts asks normalQuantile for exactly that double.
  - "halfway": p whose quantile lies within HALFWAY_WITHIN of a unit of halfway between two doubles, found by
    scanning the doubles around Φ at halfway points; and p beside ½ whose quantile lies within SCREENED of a unit of
    halfway, inside the engine's HALFWAY_SCREEN, found from √(2π)·d·(1 + πd²/3) in integers over many d = ½ − p.
    Each with z rounded to the nearer double, the distance kept, and "toward", the sign of the quantile less z, which
    names the far double across halfway.
  - "excess": for z over [−4.5, 4.5], p the double nearest Φ(z) and that p under a relative perturbation of 2^-40, Φ(z) − p rounded to a double.
Each value is repr(float(x)), the shortest literal that reads back as the double. Draws use only Python's seeded
generator, IEEE-rounded arithmetic and mpmath, never the platform's pow or log, so the file is the same everywhere.
Regenerate with:  uv run tests/tools/generate_normal_quantile_nearest_reference.py && yarn prettier --write tests/engine/fixtures/normal-quantile-nearest-reference.json
"""

import json
import math
import random
from pathlib import Path

from mpmath import mp, mpf, erfinv, ncdf, pi, sqrt

mp.dps = 60
SEED = 311
LOWEST = 1e-5
SERIES_REACH = 4.5
TAIL_DRAWS = 400
UNIFORM_DRAWS = 300
EXCESS_DRAWS = 200
HALFWAY_DRAWS = 600
HALFWAY_WITHIN = 0.01
# Doubles scanned on each side of the one nearest Φ at a halfway point.
HALFWAY_SCAN = 8
# Probabilities #311 reported, the edges of the engine's bands, and four whose quantile is within the engine's
# halfway screen (the review of #322): at the first two the step lands on the far double, at the last two on the nearer.
NAMED_PS = [0.04315, 0.025, 0.05, 0.1, 0.2, LOWEST, 0.02425, 0.25, 0.5, 0.75, 0.97575, 1 - LOWEST,
            1.1592740817154776e-5, 1.384233903752426e-5, 0.49999999991796984, 0.49999999990661625]
# The screen hunt: d = k·2^SPACING beside ½, k below 2^LARGEST_K_BITS so d²'s term is the last that moves z.
SCREEN_DRAWS = 5_000_000
SCREENED = 2.0**-21
PREFILTER = 4 * SCREENED
FIXED_POINT_BITS = 300
LARGEST_K_BITS = 33
LOWER_SPACING = -54
UPPER_SPACING = -53
ROOT_TWO_PI_FIXED = int(sqrt(2 * pi) * mpf(2) ** FIXED_POINT_BITS)


def quantile(p):
    return float(sqrt(2) * erfinv(2 * mpf(p) - 1))


def power_of_ten(exponent):
    return float(mpf(10) ** mpf(exponent))


def drawn_ps(rng):
    lower = [power_of_ten(rng.uniform(-5, -0.302)) for _ in range(TAIL_DRAWS)]
    upper = [1 - power_of_ten(rng.uniform(-5, -0.302)) for _ in range(TAIL_DRAWS)]
    across = [rng.uniform(LOWEST, 1 - LOWEST) for _ in range(UNIFORM_DRAWS)]
    return NAMED_PS + lower + upper + across


def from_halfway(p):
    """How far, in units of the nearer double's spacing, the quantile at p lies inside halfway to the next double."""
    root = sqrt(2) * erfinv(2 * mpf(p) - 1)
    nearest = float(root)
    return float(mpf(1) / 2 - abs(root - mpf(nearest)) / mpf(math.ulp(nearest)))


def halfway_case(p):
    root = sqrt(2) * erfinv(2 * mpf(p) - 1)
    toward = 1 if root > mpf(float(root)) else -1
    return {"p": p, "z": float(root), "fromHalfway": from_halfway(p), "toward": toward}


def halfway_cases(rng):
    cases = []
    for _ in range(HALFWAY_DRAWS):
        z = float(-sqrt(2) * erfinv(1 - 2 * mpf(power_of_ten(rng.uniform(-5, -0.302)))))
        centre = float(ncdf(mpf(z) + mpf(math.ulp(z)) / 2))
        scanned = [centre]
        for _ in range(HALFWAY_SCAN):
            scanned = [math.nextafter(scanned[0], 0)] + scanned + [math.nextafter(scanned[-1], 1)]
        p = min(scanned, key=from_halfway)
        # The upper half is read through 1 − p, so its mirror is kept where 1 − p is exact.
        candidates = [p] + ([1 - p] if 1 - (1 - p) == p else [])
        cases += [halfway_case(q) for q in candidates if from_halfway(q) < HALFWAY_WITHIN]
    return cases


def estimated_from_half(k, spacing):
    """The fraction of z/ulp(z) less ½, signed, for z ≈ √(2π)·d·(1 + πd²/3), d = k·2^spacing: the first term exactly
    in fixed point, the second in doubles, where its own rounding is far below SCREENED."""
    d = k * 2.0**spacing
    estimate = math.sqrt(2 * math.pi) * d
    exponent = math.frexp(estimate)[1] - 1
    shift = FIXED_POINT_BITS - spacing + exponent - 52
    fraction = (k * ROOT_TWO_PI_FIXED % (1 << shift)) / (1 << shift)
    offset = fraction + (estimate / 2.0 ** (exponent - 52)) * (math.pi / 3) * d * d - 0.5
    return offset - round(offset)


def screened_cases(rng):
    cases = []
    for draw in range(SCREEN_DRAWS):
        spacing = LOWER_SPACING if draw % 2 == 0 else UPPER_SPACING
        k = rng.randrange(1, 2**LARGEST_K_BITS)
        if abs(estimated_from_half(k, spacing)) >= PREFILTER:
            continue
        p = 0.5 - k * 2.0**spacing if spacing == LOWER_SPACING else 0.5 + k * 2.0**spacing
        if from_halfway(p) < SCREENED:
            cases.append(halfway_case(p))
    return cases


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
    out = {"quantile": [{"p": p, "z": quantile(p)} for p in drawn_ps(rng)], "excess": excess_cases(rng), "halfway": halfway_cases(rng) + screened_cases(rng)}
    target = Path(__file__).resolve().parent.parent / "engine" / "fixtures" / "normal-quantile-nearest-reference.json"
    target.write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    print(f"wrote {target}: " + ", ".join(f"{key} {len(value)}" for key, value in out.items()))


if __name__ == "__main__":
    main()
