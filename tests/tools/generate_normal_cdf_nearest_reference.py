# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0", "numpy"]
# ///
"""Reference values for the standard normal CDF where it is summed from Φ's series in double-double, |z| ≤ 4.5.

Writes tests/engine/fixtures/normal-cdf-nearest-reference.json:
  - "cdf": z drawn from a fixed seed over [−4.5, 4.5] (uniform, and log-uniform in |z| down to 1e-12 on either side),
    plus the reach's edges, a subnormal z and the z of #321, with Φ(z) rounded to a double, "fromHalfway", how far inside
    halfway to the next double Φ(z) lies, in units, and "band", 2^-52·K(z) units, K(z) = (½ + |z|/√(2π)·Σ cₙ|w|ⁿ)/Φ(z),
    the envelope of the double-double sum's error, within which the engine may answer either double beside Φ(z):
    "cdf" or "bracket", the other one, on the side of Φ(z) the signed residual gives.
  - "hard": z whose Φ lies near halfway, found by scanning the doubles z₀ + k·ulp(z₀) with Φ's quadratic about z₀ (through k²) in numpy
    and confirmed in mpmath, plus #332's review cases; the same fields.
  - "terms": for z of either sign, N, the first n ≥ |w| where |z|/√(2π)·cₙ|w|ⁿ ≤ 2^-107·F(z), F the engine's lower bound
    of Φ(z), worked in mpmath; "slack", the smallest |log2| of that ratio over n = N − 1 and N, so a ratio within
    rounding of 1 can be told apart.
  - "upper": z drawn over (4.5, 9], where the gamma tail is kept, with Φ(z) rounded; the nearest double at these points.
  - "formula": NORM.S.DIST / NORM.DIST / NORMSDIST at #321's arguments, with Φ of the literal the engine reads (its
    first 15 significant digits, the rest dropped, as Excel does).
  - "quantile": p drawn log-uniform over [Φ(−4.5), 1e-5) and their rounded complements 1 − p, where the quantile steps on
    normalCdf; z = √2·erfinv(2p − 1) at each double p, rounded, its "bracket" and "fromHalfway".
  - "truncnorm": #332's intervals and their mirrors, and intervals [a, b] narrow enough for the engine's midpoint form,
    clear of its criterion: a few to a million units of a wide; across 0 with endpoints far apart in units, symmetric or
    one end up to 2^60 times the other, with q from 2^-53 to ½ of either end; subnormal and near-subnormal ones across
    0, the long end 2^-1074 to 2^-1000, with q near ½ or either end; off 0 up to 2^-26 wide; and in far tails,
    |a| up to 2^12.5, past which no interval a unit wide is narrow. A y in them and a q, some within 2^-50 of ½.
    truncnorm's log pdf, cdf and sf at y and its ppf at q, from Φ at 80 digits, or from φ's integral scaled by φ(a) where
    the interval is too narrow or too far out for Φ's digits.
  - "midpoint": intervals [a, b] half 2^-34 to 2^-18 wide, either side of that criterion, with the midpoint form
    (b − a)·φ((a + b)/2)'s true relative error, at the exact midpoint, against Φ(b) − Φ(a).
  - "switch": wide intervals [a, b] within ±4, some with a near 0, and #332's two, each with a y where [a, y] or [y, b]
    crosses that criterion, found by bisecting the doubles, and their mirrors, where the CDF must not fall as y rises.
Each value is repr(float(x)), the shortest literal that reads back as the double. Draws use only Python's seeded
generator, IEEE-rounded +, −, ×, ÷ and nextafter in Python and numpy, and mpmath for every power, exponential and log,
never the platform's, so the file is the same everywhere.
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
TRUNCNORM_DRAWS = 600
# The reviews of #332, as a, b, y and q: both Φ round to one double, so their difference was 0; a width of two
# subnormals, whose half is one subnormal and whose sub-intervals' halves round to 0; one subnormal wide, whose own half
# rounds to 0; across 0, where a + q(b − a) cancelled, at q near ½ and, asymmetric, near 1 and its mirror near 0; and a
# far tail, where two logs near −500000 were subtracted, and its mirror; and subnormal endpoints across 0 at q just
# past ½ and its mirror, where TwoProduct's products underflowed and the quantile took the wrong sign.
REVIEW_TRUNCNORM = [(0.000424, 0.00042400000000001, 0.000424, 0.5), (0.0, 1e-323, 5e-324, 0.5), (0.0, 5e-324, 0.0, 0.5),
                    (-1e-8, 1e-8, 1e-9, 0.500000000000001), (-1e-30, 1.11022302462516e-46, 0.0, 1 - 2.0**-53),
                    (-1.11022302462516e-46, 1e-30, 0.0, 2.0**-53), (1000.0, 1000.00000000001, 1000.0, 0.5),
                    (-1000.00000000001, -1000.0, -1000.0, 0.5), (-1.31e-309, 1.31e-309, 0.0, 0.500000000000001),
                    (-1.31e-309, 1.31e-309, 0.0, 1 - 0.500000000000001)]
# Narrower than this, Φ(b) − Φ(a) at 80 digits keeps under 40 of them; the mass is integrated instead.
SCALED_BELOW = mpf(10) ** -40
NARROW_MARGIN = 2
STRADDLE_HALF_BITS = (-1000, -27)
# An asymmetric interval across 0: the short end 2^-60 to 1 of the long one; q 2^-53 to ½ from either end.
ASYMMETRY_BITS = (-60, 0)
END_Q_BITS = (-53, -1)
# Subnormal and near-subnormal intervals across 0: the long end 2^-1074 to 2^-1000.
SUBNORMAL_BITS = (-1074, -1000)
# Far tails: |a| from 8 to 2^12.5, past which no interval one unit wide is narrow; Φ's digits there come by scaling.
FAR_BITS = (3, 12.5)
SCALED_FROM = 8
SPREAD_HALF_BITS = (-60, -27)
LARGEST_WIDTH_BITS = 20
NARROW_SHARE = 2.0**-55
TRUNCNORM_DPS = 80
# Half-widths 2^-34 to 2^-18 put the midpoint form's error either side of NARROW_SHARE.
MIDPOINT_HALF_BITS = (18, 34)
MIDPOINT_DRAWS = 300
SWITCH_DRAWS = 100
SWITCH_END = 4.0
SWITCH_WIDTH_BITS = (-20, 2)
SWITCH_NEAR_ZERO_BITS = (-40, -10)
SWITCH_NEAR_ZERO_SHARE = 0.3
REVIEW_SWITCH = [(1e-9, 5e-8), (1e-9, 1.0)]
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


def bracket(exact):
    """The other double beside `exact`: past the rounded one on the side the signed residual points to."""
    nearest = float(exact)
    return nearest if exact == nearest else math.nextafter(nearest, math.inf if exact > nearest else -math.inf)


def cdf_case(z):
    exact = ncdf(mpf(z))
    return {"z": z, "cdf": float(exact), "bracket": bracket(exact), "fromHalfway": from_halfway(exact), "band": band(z)}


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
    return {"p": p, "z": float(root), "bracket": bracket(root), "fromHalfway": from_halfway(root)}


def drawn_ps(rng):
    lowest = float(log10(ncdf(-SERIES_REACH)))
    lower = [power_of_ten(rng.uniform(lowest, float(log10(SERIES_FROM)))) for _ in range(QUANTILE_DRAWS)]
    return NAMED_PS + lower + [1 - p for p in lower]


def narrow_bound(a, b):
    """The engine's narrowNormal bound h²/6 + U²e^U/2 on [a, b], worked in mpmath at its doubles."""
    half = (mpf(b) - mpf(a)) / 2
    reach = abs(mpf(a) + half) * half + half * half / 2
    return half * half / 6 + reach * reach * exp(reach) / 2


def is_narrow(a, b):
    """b > a and the bound clear of NARROW_SHARE by NARROW_MARGIN, so the engine's rounding of it cannot flip the call."""
    return b > a and narrow_bound(a, b) <= NARROW_SHARE / NARROW_MARGIN


def log_uniform(rng, low, high):
    """2 to a power drawn uniform over [low, high], rounded once from mpmath."""
    return float(mpf(2) ** mpf(rng.uniform(low, high)))


def ulp_case(rng):
    """[a, b] a few to a million units of a wide, a uniform over [−6, 6] or within 1e-3 of 0."""
    a = rng.uniform(-6, 6) if rng.random() < 0.8 else rng.uniform(-1e-3, 1e-3)
    width = max(1, int(log_uniform(rng, 0, LARGEST_WIDTH_BITS)))
    return a, a + width * math.ulp(a), a + rng.randint(1, width) * math.ulp(a)


def straddling_case(rng):
    """[a, b] across 0, its endpoints far apart in units of either, half 2^-1000 to 2^-27 wide."""
    half = log_uniform(rng, *STRADDLE_HALF_BITS)
    a, b = -half * rng.uniform(0.25, 1), half * rng.uniform(0.25, 1)
    return a, b, a + (b - a) * rng.random()


def spread_case(rng):
    """[a, b] off 0 but wide in units of a: half 2^-60 to 2^-27 of an a over [−6, 6]."""
    a = rng.uniform(-6, 6)
    b = a + 2 * log_uniform(rng, *SPREAD_HALF_BITS)
    return a, b, a + (b - a) * rng.random()


def asymmetric_case(rng):
    """[a, b] across 0, one end 2^-60 to 1 of the other, either way round, half 2^-1000 to 2^-27 wide."""
    long = log_uniform(rng, *STRADDLE_HALF_BITS)
    short = long * log_uniform(rng, *ASYMMETRY_BITS)
    a, b = (-long, short) if rng.random() < 0.5 else (-short, long)
    return a, b, a + (b - a) * rng.random()


def subnormal_case(rng):
    """[a, b] across 0 with ends near or below the smallest normal, symmetric or one end 2^-60 to 1 of the other."""
    long = log_uniform(rng, *SUBNORMAL_BITS)
    short = long * (1 if rng.random() < 0.4 else log_uniform(rng, *ASYMMETRY_BITS))
    a, b = (-long, short) if rng.random() < 0.5 else (-short, long)
    return a, b, a + (b - a) * rng.random()


def far_case(rng):
    """[a, b] in a far tail, either side, a few units of a wide."""
    a = (1 if rng.random() < 0.5 else -1) * log_uniform(rng, *FAR_BITS)
    width = max(1, int(log_uniform(rng, 0, LARGEST_WIDTH_BITS // 2)))
    return a, a + width * math.ulp(a), a + rng.randint(0, width) * math.ulp(a)


def end_q(rng):
    """q within 2^-53 to ½ of 0 or of 1."""
    share = log_uniform(rng, *END_Q_BITS)
    return share if rng.random() < 0.5 else 1 - share


def drawn_q(rng):
    """q uniform, or within 2^-50 of ½, where y crosses the middle of an interval across 0."""
    return rng.random() if rng.random() < 0.7 else 0.5 + rng.uniform(-1, 1) * 2.0**-50


def truncnorm_draw(rng):
    kind = rng.random()
    if kind < 0.2:
        return (*asymmetric_case(rng), end_q(rng))
    if kind < 0.3:
        return (*subnormal_case(rng), end_q(rng) if rng.random() < 0.5 else drawn_q(rng))
    a, b, y = ulp_case(rng) if kind < 0.5 else straddling_case(rng) if kind < 0.6 else spread_case(rng) if kind < 0.8 else far_case(rng)
    return a, b, y, drawn_q(rng)


def truncnorm_reference(a, b, y, q):
    with mp.workdps(TRUNCNORM_DPS):
        scaled = mpf(b) - mpf(a) < SCALED_BELOW or abs(a) >= SCALED_FROM
        values = scaled_values(a, b, y, q) if scaled else gauss_values(a, b, y, q)
        return {"a": a, "b": b, "y": y, "q": q, **{key: float(value) for key, value in values.items()}}


def gauss_values(a, b, y, q):
    """pdf, cdf and sf at y and ppf at q from Φ: the interval is wide enough that Φ(b) − Φ(a) keeps its digits."""
    lower, upper, at = ncdf(mpf(a)), ncdf(mpf(b)), ncdf(mpf(y))
    mass = upper - lower
    ppf = sqrt(2) * erfinv(2 * (lower + mpf(q) * mass) - 1)
    return {"logPdf": mp.log(npdf(mpf(y)) / mass), "cdf": (at - lower) / mass, "sf": (upper - at) / mass, "ppf": ppf}


def scaled_values(a, b, y, q):
    """The same from φ's integral over s in [0, 1], y = a + s(b − a), scaled by φ(a) and the width, for intervals so
    narrow that Φ's digits run out in the difference, a width so small an integral over it underflows, or a far tail,
    where Φ near 1 keeps no digits of the mass."""
    a, b, y = mpf(a), mpf(b), mpf(y)
    width = b - a
    density = lambda s: exp(-((a + s * width) ** 2 - a * a) / 2)
    mass = mp.quad(density, [0, 1])
    below = lambda s: mp.quad(density, [0, s]) / mass
    share = (y - a) / width
    ppf = a + width * mp.findroot(lambda s: below(s) - mpf(q), mpf(q))
    return {"logPdf": mp.log(density(share) / (mass * width)), "cdf": below(share), "sf": mp.quad(density, [share, 1]) / mass, "ppf": ppf}


def truncnorm_cases(rng):
    drawn = [truncnorm_draw(rng) for _ in range(TRUNCNORM_DRAWS)]
    return [truncnorm_reference(*case) for case in REVIEW_TRUNCNORM + [case for case in drawn if is_narrow(case[0], case[1])]]


def midpoint_case(rng):
    """An interval about the narrow criterion's edge, and the midpoint form's true relative error there."""
    a = rng.uniform(-6, 6)
    b = a + 2 * log_uniform(rng, -MIDPOINT_HALF_BITS[1], -MIDPOINT_HALF_BITS[0])
    with mp.workdps(TRUNCNORM_DPS):
        error = abs((mpf(b) - mpf(a)) * npdf((mpf(a) + mpf(b)) / 2) / (ncdf(mpf(b)) - ncdf(mpf(a))) - 1)
    return {"a": a, "b": b, "error": float(error)}


def criterion_edge(width, inside):
    """The largest double t in [0, width) whose sub-interval inside(t) is within NARROW_SHARE, by bisection."""
    low, high = 0.0, width
    while True:
        middle = (low + high) / 2
        if middle in (low, high):
            return low
        low, high = (middle, high) if narrow_bound(*inside(middle)) <= NARROW_SHARE else (low, middle)


def switch_ys(a, b):
    """A y where [a, y] crosses the criterion, and one where [y, b] does."""
    lower = criterion_edge(b - a, lambda t: (a, a + t))
    upper = criterion_edge(b - a, lambda t: (b - t, b))
    return [a + lower, b - upper]


def switch_interval(rng):
    """A wide [a, b] within ±SWITCH_END, a uniform or near 0 either side."""
    width = log_uniform(rng, *SWITCH_WIDTH_BITS)
    if rng.random() < SWITCH_NEAR_ZERO_SHARE:
        a = (1 if rng.random() < 0.5 else -1) * log_uniform(rng, *SWITCH_NEAR_ZERO_BITS)
    else:
        a = rng.uniform(-SWITCH_END, SWITCH_END - width)
    return a, a + width


def switch_cases(rng):
    intervals = REVIEW_SWITCH + [switch_interval(rng) for _ in range(SWITCH_DRAWS)]
    cases = [(a, b, y) for a, b in intervals for y in switch_ys(a, b)]
    return [{"a": a, "b": b, "y": y} for a0, b0, y0 in cases for a, b, y in [(a0, b0, y0), (-b0, -a0, -y0)]]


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
        "switch": switch_cases(rng),
    }
    target = Path(__file__).resolve().parent.parent / "engine" / "fixtures" / "normal-cdf-nearest-reference.json"
    target.write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    print(f"wrote {target}: " + ", ".join(f"{key} {len(value)}" for key, value in out.items()))


if __name__ == "__main__":
    main()
