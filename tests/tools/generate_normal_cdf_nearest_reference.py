# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0", "numpy"]
# ///
"""Reference values for the standard normal CDF where it is summed from Φ's series in double-double, |z| ≤ 4.5.

Writes tests/engine/fixtures/normal-cdf-nearest-reference.json:
  - "cdf": z drawn from a fixed seed over [−4.5, 4.5] (uniform, and log-uniform in |z| down to 1e-12 on either side),
    plus the reach's edges, a subnormal z and the z of #321, with Φ(z) rounded to a double, "fromHalfway", how far inside
    halfway to the next double Φ(z) lies, in units, and "band", 2^-52·K(z) units, K(z) = (½ + |z|/√(2π)·Σ cₙ|w|ⁿ)/Φ(z),
    the envelope of the double-double sum's error, within which the engine may answer either neighbour.
  - "hard": z whose Φ lies near halfway, found by scanning the doubles z₀ + k·ulp(z₀) with Φ's cubic about z₀ in numpy
    and confirmed in mpmath, plus #332's review cases; the same fields.
  - "terms": for z of either sign, N, the first n ≥ |w| where |z|/√(2π)·cₙ|w|ⁿ ≤ 2^-107·F(z), F the engine's lower bound
    of Φ(z), worked in mpmath; "slack", the smallest |log2| of that ratio over n = N − 1 and N, so a ratio within
    rounding of 1 can be told apart.
  - "upper": z drawn over (4.5, 9], where the gamma tail is kept, with Φ(z) rounded; the nearest double at these points.
  - "formula": NORM.S.DIST / NORM.DIST / NORMSDIST at #321's arguments, with Φ of the literal the engine reads (its
    first 15 significant digits, the rest dropped, as Excel does).
  - "quantile": p drawn log-uniform over [Φ(−4.5), 1e-5) and their rounded complements 1 − p, where the quantile steps on
    normalCdf; z = √2·erfinv(2p − 1) at each double p, rounded, and "fromHalfway".
  - "truncnorm": #332's interval [0.000424, 0.00042400000000001], and intervals [a, b] a few to a million units of a wide, narrow enough for the engine's midpoint mass, a y in
    them and a q, with truncnorm's pdf, cdf and sf at y and its ppf at q, from Φ at 80 digits.
  - "midpoint": intervals [a, b] half 2^-34 to 2^-18 wide, either side of that criterion, with the midpoint form
    (b − a)·φ((a + b)/2)'s true relative error, at the exact midpoint, against Φ(b) − Φ(a).
Each value is repr(float(x)), the shortest literal that reads back as the double. Draws use only Python's seeded
generator, IEEE-rounded arithmetic in Python and numpy, and mpmath, never the platform's pow or log, so the file is the
same everywhere.
Regenerate with:  uv run -q --with mpmath --with numpy python3 tests/tools/generate_normal_cdf_nearest_reference.py && yarn prettier --write tests/engine/fixtures/normal-cdf-nearest-reference.json
"""

import json
import math
import random
from decimal import ROUND_DOWN, Decimal
from pathlib import Path

import numpy as np
from mpmath import erfinv, exp, factorial, log10, mp, mpf, ncdf, npdf, pi, sqrt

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
TERM_DRAWS = 400
LITERAL_DIGITS = 15
SERIES_TERMS = 90
BAND_TERMS = 120
TAIL_SHARE = mpf(2) ** -107
# The hunt: doubles k units either side of each z₀, and the nearest-to-halfway few kept from each.
HUNT_SPAN = 2**22
HUNT_KEEP = 6
# Most starts beside −4.5, where the band is widest.
HUNT_STARTS = [(-4.5, -4.2, 16), (-4.2, -3.0, 4), (-3.0, -1.0, 3), (-1.0, 1.0, 2), (1.0, 4.4, 3)]
# The review of #332: Φ within 1e-9 and 1.4e-11 of a unit of halfway.
REVIEW_HARD_Z = [-4.49999944692736, -4.499998442135975]
TRUNCNORM_DRAWS = 120
# The review of #332: both Φ round to one double, so their difference was 0. a, b, y and q.
REVIEW_TRUNCNORM = (0.000424, 0.00042400000000001, 0.000424, 0.5)
LARGEST_WIDTH_BITS = 20
NARROW_SHARE = 2.0**-55
TRUNCNORM_DPS = 80
# Half-widths 2^-34 to 2^-18 put the midpoint form's error either side of NARROW_SHARE.
MIDPOINT_HALF_BITS = (18, 34)
MIDPOINT_DRAWS = 300
NAMED_Z = [SERIES_REACH, -SERIES_REACH, math.nextafter(SERIES_REACH, 0), math.nextafter(-SERIES_REACH, 0),
           -1.6448536269514726, -1.5, 1.5, 0.5, -0.5, 1e-300, -1e-300, 5e-324, -5e-324]
NAMED_TERM_Z = [SERIES_REACH, -SERIES_REACH, 4.0, -4.0, 2.0, -2.0, 0.5, -0.5, 0.01, -0.01, 1e-300, -1e-300]
NAMED_FORMULAS = [("NORM.S.DIST", "-1.6448536269514726", ",TRUE"), ("NORM.DIST", "-1.5", ",0,1,TRUE"), ("NORMSDIST", "-1.5", "")]
# Probabilities whose quantile #311's test held as main's snapshots; with normalCdf on the series they move.
NAMED_PS = [9.999999999999977e-6, 9.99999999e-6, 5e-6, 0.999991]


def power_of_ten(exponent):
    return float(mpf(10) ** mpf(exponent))


def from_halfway(exact):
    nearest = float(exact)
    return float(mpf(1) / 2 - abs(exact - mpf(nearest)) / mpf(math.ulp(nearest)))


def band(z):
    w = mpf(z) ** 2 / 2
    total = sum(w**n / (factorial(n) * (2 * n + 1)) for n in range(BAND_TERMS))
    return float(mpf(2) ** -52 * (mpf(1) / 2 + abs(mpf(z)) / sqrt(2 * pi) * total) / ncdf(mpf(z)))


def cdf_case(z):
    exact = ncdf(mpf(z))
    return {"z": z, "cdf": float(exact), "fromHalfway": from_halfway(exact), "band": band(z)}


def drawn_zs(rng):
    across = [rng.uniform(-SERIES_REACH, SERIES_REACH) for _ in range(UNIFORM_DRAWS)]
    reach = float(log10(SERIES_REACH))
    small = [sign * power_of_ten(rng.uniform(SMALLEST_LOG_Z, reach)) for sign in (-1, 1) for _ in range(LOG_DRAWS)]
    return NAMED_Z + across + [z for z in small if abs(z) <= SERIES_REACH]


def hunted(z0):
    """The doubles near z₀ whose Φ lies nearest halfway: Φ(z₀ + kδ)/U ≈ c₀ + c₁k + c₂k², δ = ulp(z₀), U Φ's unit."""
    step = math.ulp(z0)
    unit = mpf(math.ulp(float(ncdf(mpf(z0)))))
    density = npdf(mpf(z0))
    fractions = [float(c - mp.floor(c)) for c in (ncdf(mpf(z0)) / unit, density * step / unit)]
    curvature = float(-mpf(z0) * density * step * step / 2 / unit)
    k = np.arange(-HUNT_SPAN, HUNT_SPAN, dtype=np.float64)
    offset = np.abs(np.mod(fractions[0] + k * fractions[1] + k * k * curvature, 1.0) - 0.5)
    candidates = [z0 + float(k[i]) * step for i in np.argsort(offset, kind="stable")[: 4 * HUNT_KEEP]]
    return sorted((cdf_case(z) for z in candidates if abs(z) <= SERIES_REACH), key=lambda case: case["fromHalfway"])[:HUNT_KEEP]


def hard_cases(rng):
    starts = [rng.uniform(low, high) for low, high, count in HUNT_STARTS for _ in range(count)]
    return [cdf_case(z) for z in REVIEW_HARD_Z] + [case for z0 in starts for case in hunted(z0)]


def cdf_floor(z):
    if z >= 0:
        return mpf(1) / 2
    x = -mpf(z)
    return max(mpf(1) / 2 - x / sqrt(2 * pi), npdf(x) * x / (1 + x * x))


def term_case(z):
    w = mpf(z) ** 2 / 2
    limit = TAIL_SHARE * cdf_floor(z) * sqrt(2 * pi) / abs(mpf(z))
    ratio = lambda n: w**n / (factorial(n) * (2 * n + 1)) / limit
    n = next(n for n in range(SERIES_TERMS + 1) if n == SERIES_TERMS or (n >= w and ratio(n) <= 1))
    slack = min(abs(float(mp.log(ratio(m), 2))) for m in (n - 1, n) if m >= 0 and ratio(m) > 0) if n > 0 else math.inf
    return {"z": z, "terms": n, "slack": min(slack, abs(float(w - mp.nint(w))))}


def read_literal(text):
    """The double the engine reads from a numeric literal: its first LITERAL_DIGITS significant digits."""
    value = Decimal(text)
    return float(value.quantize(Decimal(1).scaleb(value.adjusted() - LITERAL_DIGITS + 1), rounding=ROUND_DOWN))


def quantile_case(p):
    root = sqrt(2) * erfinv(2 * mpf(p) - 1)
    return {"p": p, "z": float(root), "fromHalfway": from_halfway(root)}


def drawn_ps(rng):
    lowest = float(log10(ncdf(-SERIES_REACH)))
    lower = [power_of_ten(rng.uniform(lowest, float(log10(SERIES_FROM)))) for _ in range(QUANTILE_DRAWS)]
    return NAMED_PS + lower + [1 - p for p in lower]


def is_narrow(a, b):
    """The engine's narrowLogMass criterion, in the same doubles."""
    half = (b - a) / 2
    middle = a + half
    reach = abs(middle) * half + half * half / 2
    return half > 0 and half * half / 6 + reach * reach * math.exp(reach) / 2 <= NARROW_SHARE


def truncnorm_case(rng):
    a = rng.uniform(-6, 6) if rng.random() < 0.8 else rng.uniform(-1e-3, 1e-3)
    width = max(1, int(2 ** rng.uniform(0, LARGEST_WIDTH_BITS)))
    return truncnorm_reference(a, a + width * math.ulp(a), a + rng.randint(1, width) * math.ulp(a), rng.random())


def truncnorm_reference(a, b, y, q):
    with mp.workdps(TRUNCNORM_DPS):
        lower, upper, at = ncdf(mpf(a)), ncdf(mpf(b)), ncdf(mpf(y))
        mass = upper - lower
        quantile = sqrt(2) * erfinv(2 * (lower + mpf(q) * mass) - 1)
        values = {"pdf": npdf(mpf(y)) / mass, "cdf": (at - lower) / mass, "sf": (upper - at) / mass}
        return {"a": a, "b": b, "y": y, "q": q, "ppf": float(quantile), **{key: float(value) for key, value in values.items()}}


def truncnorm_cases(rng):
    drawn = [truncnorm_reference(*REVIEW_TRUNCNORM)] + [truncnorm_case(rng) for _ in range(TRUNCNORM_DRAWS)]
    return [case for case in drawn if case["b"] > case["a"] and is_narrow(case["a"], case["b"])]


def midpoint_case(rng):
    """An interval about the narrow criterion's edge, and the midpoint form's true relative error there."""
    a = rng.uniform(-6, 6)
    b = a + 2 * 2.0 ** -rng.uniform(*MIDPOINT_HALF_BITS)
    with mp.workdps(TRUNCNORM_DPS):
        error = abs((mpf(b) - mpf(a)) * npdf((mpf(a) + mpf(b)) / 2) / (ncdf(mpf(b)) - ncdf(mpf(a))) - 1)
    return {"a": a, "b": b, "error": float(error)}


def main():
    rng = random.Random(SEED)
    out = {
        "cdf": [cdf_case(z) for z in drawn_zs(rng)],
        "upper": [{"z": z, "cdf": float(ncdf(mpf(z)))} for z in [rng.uniform(SERIES_REACH, UPPER_END) for _ in range(UPPER_DRAWS)] if z > SERIES_REACH],
        "formula": [{"formula": f"={name}({z}{rest})", "cdf": float(ncdf(mpf(read_literal(z))))} for name, z, rest in NAMED_FORMULAS],
        "quantile": [quantile_case(p) for p in drawn_ps(rng)],
        "terms": [term_case(z) for z in NAMED_TERM_Z + [rng.uniform(-SERIES_REACH, SERIES_REACH) for _ in range(TERM_DRAWS)] if z != 0],
        "hard": hard_cases(rng),
        "truncnorm": truncnorm_cases(rng),
        "midpoint": [midpoint_case(rng) for _ in range(MIDPOINT_DRAWS)],
    }
    target = Path(__file__).resolve().parent.parent / "engine" / "fixtures" / "normal-cdf-nearest-reference.json"
    target.write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    print(f"wrote {target}: " + ", ".join(f"{key} {len(value)}" for key, value in out.items()))


if __name__ == "__main__":
    main()
