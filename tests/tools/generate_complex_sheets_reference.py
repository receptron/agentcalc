# /// script
# requires-python = ">=3.10"
# ///
"""Reference values of IMLOG, IMTANH and IMCOTH (Python's cmath) for the Google Sheets complex functions,
and of IMCOT, whose cotangent IMCOTH is built on.

Writes tests/engine/fixtures/complex-sheets-reference.json, which tests/engine/test_complexSheetsReference.ts
compares the engine against. z is drawn near the origin, at moderate sizes, where tanh has
nearly reached ±1, very close to 0 (where a cotangent's denominator would cancel), and on either
axis so close to 0 that its square is subnormal (off the axes the engine, as Excel, refuses a log there),
and beside the poles of tanh and coth (where a tangent's denominator would cancel); the bases include fractions, e and large ones. The draw is seeded, so the values
regenerate exactly (run `yarn format` afterwards for the committed layout).
Regenerate with:  python3 tests/tools/generate_complex_sheets_reference.py
"""

import cmath
import json
import math
import random
from pathlib import Path

SEED = 1113
CASES_PER_REGION = 40
REGIONS = [1.0, 20.0, 300.0]
TINY_EXPONENTS = (-12.0, -2.0)
# Where a part's square is subnormal: below the smallest normal double, above the smallest subnormal.
UNDERFLOW_EXPONENTS = (-161.5, -154.0)
BASES = [0.001, 0.5, 2.0, 3.5, math.e, 10.0, 1e5]
OUT = Path(__file__).resolve().parent.parent / "engine" / "fixtures" / "complex-sheets-reference.json"


def parts(value):
    return [value.real, value.imag]


def fifteen_digits(x):
    """x with 15 significant digits, as the engine reads a part of complex text."""
    return float(f"{x:.15g}")


def draws(rng):
    for size in REGIONS:
        for _ in range(CASES_PER_REGION):
            yield complex(fifteen_digits(rng.uniform(-size, size)), fifteen_digits(rng.uniform(-math.pi, math.pi)))
    for _ in range(CASES_PER_REGION):
        yield complex(tiny(rng), tiny(rng))
    for index in range(CASES_PER_REGION):
        part = tiny(rng, UNDERFLOW_EXPONENTS)
        yield complex(part, 0.0) if index % 2 == 0 else complex(0.0, part)
    for _ in range(CASES_PER_REGION):
        pole = rng.choice([-1, 1]) * rng.choice([1, 2]) * math.pi / 2
        yield complex(tiny(rng), fifteen_digits(pole + tiny(rng)))


def tiny(rng, exponents=TINY_EXPONENTS):
    """A part of either sign between 10^low and 10^high, spread evenly over the exponents."""
    return fifteen_digits(rng.choice([-1, 1]) * 10 ** rng.uniform(*exponents))


def case(rng, z):
    base = rng.choice(BASES)
    return {
        "z": parts(z),
        "base": base,
        "log": parts(cmath.log(z) / math.log(base)),
        "tanh": parts(cmath.tanh(z)),
        "coth": parts(1 / cmath.tanh(z)),
        "cot": parts(1 / cmath.tan(z)),
    }


def main():
    rng = random.Random(SEED)
    cases = [case(rng, z) for z in draws(rng)]
    OUT.write_text(json.dumps({"cases": cases}, indent=2) + "\n")


if __name__ == "__main__":
    main()
