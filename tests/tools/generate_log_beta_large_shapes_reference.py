# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""ln B(a, b) for two shapes from 10 up, where ln Γ(p) − p·ln(p + q) cancels down to a few ulps of ln Γ(p).

Writes tests/engine/fixtures/log-beta-large-shapes-reference.json, which tests/engine/test_betaLargeShapeFront.ts
compares logBeta against to a few ulps of ln B itself. Each value is ln Γ(a) + ln Γ(b) − ln Γ(a + b) at enough digits
to carry the cancellation: the working precision grows with the digits of a + b.
Regenerate with:  uv run tests/tools/generate_log_beta_large_shapes_reference.py,
then:  npx prettier --write tests/engine/fixtures/log-beta-large-shapes-reference.json
"""

import json
import math
import random
from pathlib import Path

import mpmath

DIGITS = 40
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "log-beta-large-shapes-reference.json"
# The issue's shapes (#898), equal shapes, the Stirling switch, and shapes near the largest number.
FIXED_PAIRS = [
    (414959256524.91095, 402557011141.3877),
    (10, 10),
    (10, 1e15),
    (37, 54),
    (1e6, 1e6),
    (1e100, 2e100),
    (1.7e308, 100),
]
SEED = 898
GENERATED = 60
SMALLEST_SHAPE = 10
LARGEST_SHAPE = 1e15
# Half the generated pairs lie within e^±2 of each other, where the two large terms cancel the most.
NEAR_SPREAD = 4


def log_beta(a, b):
    # a + b is formed inside the working precision, so it is exact.
    with mpmath.workdps(DIGITS + int(math.log10(a + b)) + 5):
        a, b = mpmath.mpf(a), mpmath.mpf(b)
        return float(mpmath.loggamma(a) + mpmath.loggamma(b) - mpmath.loggamma(a + b))


def log_uniform(rng):
    return math.exp(math.log(SMALLEST_SHAPE) + rng.random() * (math.log(LARGEST_SHAPE) - math.log(SMALLEST_SHAPE)))


def generated_pair(rng, index):
    a = log_uniform(rng)
    if index % 2 == 0:
        return a, max(SMALLEST_SHAPE, a * math.exp((rng.random() - 0.5) * NEAR_SPREAD))
    return a, log_uniform(rng)


def main():
    rng = random.Random(SEED)
    pairs = FIXED_PAIRS + [generated_pair(rng, index) for index in range(GENERATED)]
    cases = [{"a": a, "b": b, "value": log_beta(a, b)} for a, b in pairs]
    FIXTURE.write_text(json.dumps({"mpmath": mpmath.__version__, "cases": cases}, indent=2) + "\n")
    print(f"{len(cases)} cases -> {FIXTURE}")


if __name__ == "__main__":
    main()
