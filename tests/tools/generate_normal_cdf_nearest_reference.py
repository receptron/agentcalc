# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference values for the standard normal CDF where it is summed from Φ's series in double-double, |z| ≤ 4.5.

Writes tests/engine/fixtures/normal-cdf-nearest-reference.json:
  - "cdf": z drawn from a fixed seed over [−4.5, 4.5] (uniform, and log-uniform in |z| down to 1e-12 on either side),
    plus the reach's edges, a subnormal z and the z of #321, with Φ(z) rounded to a double.
  - "upper": z drawn over (4.5, 9], where the gamma tail is kept and Φ is within half a unit of 1, with Φ(z) rounded.
  - "formula": NORM.S.DIST / NORM.DIST / NORMSDIST at #321's arguments, with Φ of the literal the engine reads (its
    first 15 significant digits, the rest dropped, as Excel does).
  - "quantile": p drawn log-uniform over [Φ(−4.5), 1e-5) and their mirrors 1 − p where exact, where the quantile steps on
    normalCdf; z = √2·erfinv(2p − 1) rounded, and "fromHalfway", how far inside halfway to the next double it lies, in units.
Each value is repr(float(x)), the shortest literal that reads back as the double. Draws use only Python's seeded
generator, IEEE-rounded arithmetic and mpmath, never the platform's pow or log, so the file is the same everywhere.
Regenerate with:  uv run -q --with mpmath python3 tests/tools/generate_normal_cdf_nearest_reference.py && yarn prettier --write tests/engine/fixtures/normal-cdf-nearest-reference.json
"""

import json
import math
import random
from decimal import ROUND_DOWN, Decimal
from pathlib import Path

from mpmath import mp, mpf, erfinv, log10, ncdf, sqrt

mp.dps = 60
SEED = 321
SERIES_REACH = 4.5
UPPER_END = 9.0
SERIES_FROM = 1e-5
UNIFORM_DRAWS = 3000
LOG_DRAWS = 500
SMALLEST_LOG_Z = -12
UPPER_DRAWS = 300
QUANTILE_DRAWS = 600
LITERAL_DIGITS = 15
NAMED_Z = [SERIES_REACH, -SERIES_REACH, math.nextafter(SERIES_REACH, 0), math.nextafter(-SERIES_REACH, 0),
           -1.6448536269514726, -1.5, 1.5, 0.5, -0.5, 1e-300, -1e-300, 5e-324, -5e-324]
NAMED_FORMULAS = [("NORM.S.DIST", "-1.6448536269514726", ",TRUE"), ("NORM.DIST", "-1.5", ",0,1,TRUE"), ("NORMSDIST", "-1.5", "")]
# Probabilities whose quantile #311's test held as main's snapshots; with normalCdf on the series they move.
NAMED_PS = [9.999999999999977e-6, 9.99999999e-6, 5e-6, 0.999991]


def power_of_ten(exponent):
    return float(mpf(10) ** mpf(exponent))


def rounded_cdf(z):
    return float(ncdf(mpf(z)))


def drawn_zs(rng):
    across = [rng.uniform(-SERIES_REACH, SERIES_REACH) for _ in range(UNIFORM_DRAWS)]
    reach = float(log10(SERIES_REACH))
    small = [sign * power_of_ten(rng.uniform(SMALLEST_LOG_Z, reach)) for sign in (-1, 1) for _ in range(LOG_DRAWS)]
    return NAMED_Z + across + [z for z in small if abs(z) <= SERIES_REACH]


def read_literal(text):
    """The double the engine reads from a numeric literal: its first LITERAL_DIGITS significant digits."""
    value = Decimal(text)
    return float(value.quantize(Decimal(1).scaleb(value.adjusted() - LITERAL_DIGITS + 1), rounding=ROUND_DOWN))


def quantile_case(p):
    root = sqrt(2) * erfinv(2 * mpf(p) - 1)
    nearest = float(root)
    return {"p": p, "z": nearest, "fromHalfway": float(mpf(1) / 2 - abs(root - mpf(nearest)) / mpf(math.ulp(nearest)))}


def drawn_ps(rng):
    lowest = float(log10(ncdf(-SERIES_REACH)))
    lower = [power_of_ten(rng.uniform(lowest, math.log10(SERIES_FROM))) for _ in range(QUANTILE_DRAWS)]
    return NAMED_PS + lower + [1 - p for p in lower if 1 - (1 - p) == p]


def main():
    rng = random.Random(SEED)
    out = {
        "cdf": [{"z": z, "cdf": rounded_cdf(z)} for z in drawn_zs(rng)],
        "upper": [{"z": z, "cdf": rounded_cdf(z)} for z in [rng.uniform(SERIES_REACH, UPPER_END) for _ in range(UPPER_DRAWS)] if z > SERIES_REACH],
        "formula": [{"formula": f"={name}({z}{rest})", "cdf": rounded_cdf(read_literal(z))} for name, z, rest in NAMED_FORMULAS],
        "quantile": [quantile_case(p) for p in drawn_ps(rng)],
    }
    target = Path(__file__).resolve().parent.parent / "engine" / "fixtures" / "normal-cdf-nearest-reference.json"
    target.write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    print(f"wrote {target}: " + ", ".join(f"{key} {len(value)}" for key, value in out.items()))


if __name__ == "__main__":
    main()
