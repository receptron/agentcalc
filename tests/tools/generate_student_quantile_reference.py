# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for Student's t quantile near p = ½, where the answer is small, and for the mass
P(0 < T < t) the engine now solves there.

Writes tests/engine/fixtures/student-quantile-reference.json, which tests/engine/test_studentCentralQuantile.ts
compares studentQuantile, T.INV, T.INV.2T and studentCentralMass against.

The mass is t·Γ((ν+1)/2) / (√(νπ)·Γ(ν/2)) · 2F1(½, (ν+1)/2; 3/2; −t²/ν), by mpmath's hyp2f1, and the quantile is
its root found by mpmath's findroot, both at 400 bits and for the double p the engine reads: near ½ the decimal
p and the double p differ in the answer's leading digits. Python's float of an mpf rounds correctly.
Regenerate with:  uv run tests/tools/generate_student_quantile_reference.py
"""

import json
import math
import random
from pathlib import Path

import mpmath

SEED = 133
PRECISION_BITS = 400
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "student-quantile-reference.json"
HALF = mpmath.mpf(1) / 2
# Fractional, small, moderate, and large ν, on both sides of the engine's large-ν switch at 1e8.
FREEDOMS = [0.5, 1, 2, 3, 7, 30, 1000, 1e6, 9.9e7, 1e9]
# Distances of p from ½, as powers of ten: from one ulp of ½ out to the switch at ¼.
DISTANCE_EXPONENTS = (-16.3, -0.61)
DRAWS_PER_FREEDOM = 6
MASS_POINTS = [1e-300, 1e-160, 1e-17, 1e-8, 0.01, 0.3, 1.0]
INTEGER_FREEDOMS = [1, 7, 30]

mpmath.mp.prec = PRECISION_BITS
rng = random.Random(SEED)


def central_mass(t, df):
    """P(0 < T < t) for t ≥ 0."""
    df = mpmath.mpf(df)
    front = mpmath.exp(mpmath.loggamma((df + 1) / 2) - mpmath.loggamma(df / 2)) / mpmath.sqrt(df * mpmath.pi)
    return t * front * mpmath.hyp2f1(HALF, (df + 1) / 2, mpmath.mpf(3) / 2, -t * t / df)


def lower_quantile(p, df):
    """The t with P(T ≤ t) = p, for the double p."""
    target = mpmath.mpf(p) - HALF
    if target == 0:
        return mpmath.mpf(0)
    size = mpmath.findroot(lambda u: central_mass(u, df) - abs(target), abs(target) * mpmath.sqrt(2 * mpmath.pi), tol=mpmath.mpf(2) ** -(PRECISION_BITS - 20))
    return mpmath.sign(target) * size


def quantile_case(p, df):
    return {"kind": "quantile", "p": p, "df": df, "t": float(lower_quantile(p, df))}


def drawn_probabilities():
    """p just below and just above ½, at distances spread evenly in their exponent."""
    distances = [10 ** rng.uniform(*DISTANCE_EXPONENTS) for _ in range(DRAWS_PER_FREEDOM)]
    return [0.5 - d for d in distances] + [0.5 + d for d in distances]


def edge_probabilities():
    """The neighbours of ½ and of the switches at ¼ and ¾."""
    neighbours = [math.nextafter(0.5, 0), math.nextafter(0.5, 1)]
    return neighbours + [q for edge in (0.25, 0.75) for q in (math.nextafter(edge, 0), edge, math.nextafter(edge, 1))]


def main():
    cases = []
    for df in FREEDOMS:
        cases += [quantile_case(p, df) for p in drawn_probabilities() + edge_probabilities()]
        cases += [{"kind": "mass", "t": t, "df": df, "mass": float(central_mass(mpmath.mpf(t), df))} for t in MASS_POINTS]
    for df in INTEGER_FREEDOMS:
        for p in (0.4999999, 0.5000001, 0.49999999999999):
            cases.append({"kind": "inverse", "p": p, "df": df, "t": float(lower_quantile(p, df))})
            cases.append({"kind": "twoTailed", "p": 2 * (1 - p) if p > 0.5 else 2 * p, "df": df, "t": float(abs(lower_quantile(p, df)))})
    FIXTURE.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
    print(f"{len(cases)} cases -> {FIXTURE}")


if __name__ == "__main__":
    main()
