# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for truncnorm, the standard normal cut to [a, b], where Φ(b) − Φ(a) cancels.

At 400 bits the mass of [lo, hi] is Q(lo) − Q(hi) on a half-line, Q(x) = erfc(x/√2)/2, and 1 − Q(−a) − Q(b) across 0,
so a narrow interval keeps its digits. The CDF and SF at y are the masses of [a, y] and [y, b] over that of [a, b], the
PDF φ(y) over it, and the quantile at q is bisected in y over [a, b] to far past a double's digits. Python's float of
an mpf rounds a normal value correctly; a subnormal root is rounded to its grid in mpmath (extreme_case), since the
bisected value is itself rounded once already. Every input is a double.

Writes tests/engine/fixtures/truncnorm-narrow-reference.json, which tests/engine/test_truncnormNarrow.ts compares
DIST's truncnorm against.
Regenerate with:  MPLBACKEND=Agg uv run --with mpmath==1.3.0 python -I tests/tools/generate_truncnorm_narrow_reference.py
"""

import json
import math
import random
from pathlib import Path

import mpmath

SEED = 336
PRECISION_BITS = 400
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "truncnorm-narrow-reference.json"
BISECTIONS = 200
QUANTILES = [1e-9, 0.3, 0.5, 0.9, 1 - 2**-40]
# #336's examples (y, a, b): a narrow sub-interval of a wide interval, its mirror, a narrow whole interval and its
# neighbour, a far tail, an interval a few doubles wide, and one across 0.
EXAMPLES = [
    (2.68095682795178e-8, 1e-9, 5e-8),
    (2.68095682795178e-8, 1e-9, 1.0),
    (-2.68095682795178e-8, -1.0, -1e-9),
    (1.5e-8, 1e-8, 3.58095682795178e-8),
    (1.5e-8, 1e-8, 3.58095682795179e-8),
    (1000.0005, 1000.0, 1000.001),
    (-0.14919999999999997, -0.1492, -0.14919999999999994),
    (5e-10, -1e-9, 1e-9),
    (0.25, -0.17, 2.7),
]
# Quantiles (q, a, b) at a support's end: the last q below 1 on a narrow interval, and a tiny q whose root is within a
# unit of a.
PPF_EXAMPLES = [(1 - 2**-53, -0.00390625, 0.001953125), (1e-20, 0.05859375, 10.0)]
# DIST's truncnorm at extremes (kind, x, a, b): a root within half a unit of a huge end; roots a few units and most of
# a unit past one, where Newton's first step from the end rounds away; a tiny quantile on a vast interval, densities
# past exp's range, a representable subnormal tail, the median of a nearly symmetric interval, intervals a subnormal
# or two wide, and each one's mirror.
SMALLEST = 5e-324
SMALLEST_NORMAL = 2.0**-1022
ROOT_MAX = 1.3407807929942596e154
MAX_DOUBLE = 1.7976931348623157e308
NEXT_BELOW_MAX = 1.7976931348623155e308
EXTREMES = [
    ("ppf", 0.9, 1e9, 1e60),
    ("ppf", 0.1, -1e60, -1e9),
    ("ppf", 1 - 2**-53, 2e8, 1e60),
    ("ppf", 2**-53, -1e60, -2e8),
    ("ppf", 0.9846, 2e8, 1e60),
    ("ppf", 0.0154, -1e60, -2e8),
    ("ppf", 1e-20, 0.0, 1e100),
    ("ppf", 0.1, -1e200, 1e200),
    ("ppf", 0.09999999999999999, -1e200, 1e200),
    ("ppf", 0.5, -9.0, 10.0),
    ("ppf", 0.5, -10.0, 9.0),
    ("ppf", 0.5, 0.0, 2 * SMALLEST),
    ("sf", 1e155, -1.0, 2e155),
    ("cdf", -1e155, -2e155, 1.0),
    ("pdf", 1e308, 1e308, 1.5e308),
    ("pdf", -1e308, -1.5e308, -1e308),
    ("pdf", ROOT_MAX, ROOT_MAX, 2 * ROOT_MAX),
    ("sf", 10000.074, 10000.0, 10001.0),
    ("cdf", -10000.074, -10001.0, -10000.0),
    ("cdf", SMALLEST, 0.0, 2 * SMALLEST),
    ("sf", SMALLEST, 0.0, 2 * SMALLEST),
    ("cdf", 0.0, -SMALLEST, SMALLEST),
    ("sf", 0.0, -SMALLEST, SMALLEST),
    # Adjacent q whose roots are the same double several units from a huge end, and their mirrors.
    ("ppf", 0.000074, -1e60, -1.1e8),
    ("ppf", 0.000075, -1e60, -1.1e8),
    ("ppf", 0.999926, 1.1e8, 1e60),
    ("ppf", 0.999925, 1.1e8, 1e60),
    # A tiny q whose root is past 0 on a support that barely reaches below it.
    ("ppf", 1e-17, -1e-20, 10.0),
    # A root at an end whose far tail is 0 there, one whose neighbour's tail underflows, and a steep median.
    ("ppf", 0.99, 1.0, 1 + 2**-52),
    ("ppf", 0.01, -1 - 2**-52, -1.0),
    ("ppf", 1e-300, -1e60, -1.9e9),
    ("ppf", 0.5, 8e7, 1e60),
    ("ppf", 0.5, -1e60, -8e7),
    # A far quantile the search must reach from any start, and one near the upper end of a flat interval.
    ("ppf", 1e-300, -1e60, -1.0),
    ("ppf", 1 - 2**-53, -1e-20, 0.0),
    # A subnormal part of an interval just wider than flat, and just narrower; densities at the largest doubles.
    ("cdf", SMALLEST, 0.0, 2**-60),
    ("sf", -SMALLEST, -(2**-60), 0.0),
    ("cdf", SMALLEST, 0.0, 2**-61),
    ("pdf", NEXT_BELOW_MAX, NEXT_BELOW_MAX, MAX_DOUBLE),
    ("pdf", -NEXT_BELOW_MAX, -MAX_DOUBLE, -NEXT_BELOW_MAX),
    # A narrow half across 0 with a subnormal end, and a flat interval whose median is off 0 by less than its width's unit.
    ("cdf", 0.0, -SMALLEST, 2**-60),
    ("sf", 0.0, -(2**-60), SMALLEST),
    ("ppf", 1e-306, -SMALLEST, 2**-60),
    ("ppf", 7e-306, 0.0, 2**-60),
    ("ppf", 0.5, -(2**-64), 2**-64 + 2**-116),
    ("ppf", 0.5, -(2**-64) - 2**-116, 2**-64),
    # Flat intervals a unit and a subnormal wide, whose root is nearer the far end; subnormal halves on a wide support.
    ("ppf", 0.75, 2**-10, 2**-10 + 2**-62),
    ("ppf", 0.25, -(2**-10) - 2**-62, -(2**-10)),
    ("ppf", 0.75, 0.0, SMALLEST),
    ("ppf", 0.25, -SMALLEST, 0.0),
    ("cdf", SMALLEST, -SMALLEST, 1.0),
    ("sf", -SMALLEST, -1.0, SMALLEST),
    # A narrow part at an end away from 0 on an interval across it, and the quantile there.
    ("cdf", -(2**-8) + 2**-61, -(2**-8), 1.0),
    ("sf", 2**-8 - 2**-61, -1.0, 2**-8),
    ("ppf", 2.52277e-19, -(2**-8), 1.0),
    # Subnormal q. Where a ≤ -1 the CDF near the root is solved in logs: across 0, below 0, a vast lower half, an
    # interval symmetric about 0, and one whose root is the upper of its two neighbouring doubles. Where a > -1 the CDF
    # itself answers: a root within a unit of a tiny positive end, and positive roots where the lower end is a negative
    # subnormal. Then normal q from the smallest one up, solved by the CDF itself.
    ("ppf", SMALLEST, -40.0, 0.1),
    ("ppf", SMALLEST, -100.0, -1.0),
    ("ppf", 1e-310, -100.0, -1.0),
    ("ppf", 1e-320, -1e60, -1.0),
    ("ppf", SMALLEST, -38.5, 38.5),
    ("ppf", 4 * SMALLEST, -200.0, -50.0),
    ("ppf", 1e-320, 1e-300, 1.0),
    ("ppf", 1e-320, -SMALLEST, 10.0),
    ("ppf", 2 * SMALLEST, -SMALLEST, 10.0),
    ("ppf", 1e-310, -1e-322, 1.0),
    # For subnormal q and a > -1 the root is a short step from a: a few steps from 0, from a negative subnormal, and from a
    # positive one; a full-width subnormal root and a q just below the smallest normal one; and an end far enough
    # from 0 that the step is below half its unit.
    ("ppf", 3 * SMALLEST, -SMALLEST, 10.0),
    ("ppf", 7 * SMALLEST, 0.0, 1.0),
    ("ppf", 5 * SMALLEST, 3 * SMALLEST, 2.0),
    ("ppf", 2**-1030, -5 * SMALLEST, 3.0),
    ("ppf", SMALLEST_NORMAL - 8 * SMALLEST, 0.0, 0.77),
    ("ppf", 2**-1040, 0.5, 2.0),
    ("ppf", SMALLEST_NORMAL, -37.446999999999996, 1.0),
    ("ppf", 2.5e-308, -100.0, -1.0),
    ("ppf", 3e-308, -40.0, 0.1),
]
# ln CDF (x, a, b) where the CDF is subnormal or below the doubles, a ≤ -1: across 0, below 0 by the mirror's SF, one
# double above a far lower end, and a CDF of about e^-1253 that rounds to 0.
LOG_CDFS = [
    (-38.48341816552419, -40.0, 0.1),
    (-38.51520294644469, -100.0, -1.0),
    (-39.99999999999999, -40.0, 0.1),
    (-99.99999999999999, -100.0, -1.0),
    (-50.0, -100.0, -1.0),
]
# mpmath's erfc overflows a float past about 1e154; well before that Q's asymptotic series serves.
ASYMPTOTIC_FROM = 10**6
ASYMPTOTIC_TERMS = 60
# Within this of 0 a difference of erfc's loses a subnormal-wide mass to the precision; one of erf's keeps it.
NEAR_ZERO = 1e-100
# Enough halvings to bring the widest interval above to past a double's digits at its root.
EXTREME_BISECTIONS = 1500
# Samples for DIST.FIT: truncnorm cut at their ends peaks at a finite scale exactly where the exponential family
# e^(η₁v + η₂v²) on [0, 1] fits them with η₂ < 0, its moments matching the sample's.
FIT_SAMPLES = [
    [-1, -0.5773, 0, 0, 0, 0, 0.5773, 1],
    [1, 2, 3, 3, 4, 5],
    [1, 2, 2, 3, 3, 4],
    [0, 0.1, 0.2, 0.3, 0.5, 0.8, 1.6, 3],
    [0, 0.05, 0.1, 0.1, 0.2, 0.4, 1],
    [0, 0.5, 0.5, 0.5, 1],
    [0, 0.3, 0.9, 1, 1, 1],
    [0, 0.3, 0.35, 0.4, 0.4, 0.45, 0.5, 1],
    [0, 0.6, 0.65, 0.7, 0.7, 0.72, 0.8, 0.85, 1],
    [-1e308, 0, 0, 0, 0, 0, 1e308],
]
# Samples with loc held: the family is e^(η(x − loc)²) alone, whose loglik is concave in η, so a peak at a finite scale
# exists exactly where the sample's mean (v − c)² is below the uniform's on [0, 1].
FIT_HELD = [
    ([0, 1], 1e6),
    ([0, 1], 0.5),
    ([-1, -0.5773, 0, 0, 0, 0, 0.5773, 1], 0.0),
    ([0, 0.3, 0.35, 0.4, 0.4, 0.45, 0.5, 1], 0.4),
    ([0, 0.01, 0.02, 0.05, 1], -1e6),
    ([0, 0.95, 0.97, 0.99, 1], 1e6),
    ([0, 1, 1, 1.5, 1.5, 2, 2, 3], 2e14),
    ([0, 1, 1, 1.5, 1.5, 2, 2, 3], 3 - 2e14),
    ([3, 2, 2, 1.5, 1.5, 1, 1, 0], -2e14),
    ([0, 2, 2, 2, 3, 3, 3, 5], -100),
    ([x + 2**52 for x in [0, 2, 2, 2, 3, 3, 3, 5]], -100 + 2**52),
    ([1e308, 1.1e308, 1.1e308, 1.1e308, 1.1e308, 1.1e308, 1.2e308], 1.1e308),
    ([-1, 0.25, 0.25, 0.25, -0.25, -0.25, -0.25000000000000044, 1], 5e14),
    ([-1e308] * 20 + [0] * 100 + [1e308] * 20, 0.0),
    ([0, 0.5, 0.5, 0.5, 0.5, 0.5, 1], 1e308),
    ([0, 0.25, 0.25, 0.25, 0.25, 0.25, 0.5], 1e308),
    ([-0.5, 0, 1e-310, 0.5], 1e308),
    ([0.5, 0, -1e-310, -0.5], -1e308),
    ([-1e-10, 0, SMALLEST, 1e-10], 1e308),
    ([-SMALLEST, 0, 0, 0, 0, 0, SMALLEST], 1e308),
    ([-4e305, 0, 0, 4e304], 1.797e308),
    ([-2e305, 0, 0, 2e304], 0.8985e308),
    ([-2e305, 1e299, 2e305], 1.797e308),
    ([-1e305, 5e298, 1e305], 0.8985e308),
]
# Digits kept past a held loc's square in its mean square.
HELD_DIGITS = 60
# Parts far out whose mass over the containing interval's unit is subnormal or near it.
TAIL_PARTS = [(37.617, 37.617 + 0.001), (38.0, 38.0 + 2**-47), (38.578, 38.578 + 2**-47)]
DRAWS = 160
# Where the interval sits, as log10 |a|, and its width as log10 of a share of max(1, |a|).
PLACE_EXPONENTS = (-10, 2.5)
WIDTH_EXPONENTS = (-14, 1)
# A share of draws on a wide interval with y a narrow distance inside one end.
SUB_INTERVAL_SHARE = 0.4
ACROSS_ZERO_SHARE = 0.15

mpmath.mp.prec = PRECISION_BITS
rng = random.Random(SEED)
ROOT_HALF = 1 / mpmath.sqrt(2)


def mills_series(x):
    """Q(x)/φ(x) = (1/x)·Σ (−1)^k (2k − 1)!!/x^(2k); from ASYMPTOTIC_FROM the first term left out is far below 400 bits."""
    terms = [mpmath.mpf(1)]
    for k in range(1, ASYMPTOTIC_TERMS):
        terms.append(-terms[-1] * (2 * k - 1) / (x * x))
    return mpmath.fsum(terms) / x


def upper(x):
    x = mpmath.mpf(x)
    if abs(x) < ASYMPTOTIC_FROM:
        return mpmath.erfc(x * ROOT_HALF) / 2
    tail = mpmath.exp(-x * x / 2) / mpmath.sqrt(2 * mpmath.pi) * mills_series(abs(x))
    return tail if x > 0 else 1 - tail


def mass(lo, hi):
    """Φ(hi) − Φ(lo) without cancellation."""
    if max(abs(lo), abs(hi)) < NEAR_ZERO:
        return (mpmath.erf(mpmath.mpf(hi) * ROOT_HALF) - mpmath.erf(mpmath.mpf(lo) * ROOT_HALF)) / 2
    if lo >= 0:
        return upper(lo) - upper(hi)
    if hi <= 0:
        return upper(-hi) - upper(-lo)
    return 1 - upper(-lo) - upper(hi)


def quantile(q, a, b, total, bisections=BISECTIONS):
    target = mpmath.mpf(q) * total
    low, high = mpmath.mpf(a), mpmath.mpf(b)
    for _ in range(bisections):
        middle = (low + high) / 2
        if mass(a, middle) < target:
            low = middle
        else:
            high = middle
    return (low + high) / 2


def case(y, a, b):
    total = mass(a, b)
    density = mpmath.exp(-mpmath.mpf(y) ** 2 / 2) / mpmath.sqrt(2 * mpmath.pi)
    return {
        "y": y,
        "a": a,
        "b": b,
        "logMass": float(mpmath.log(total)),
        "pdf": float(density / total),
        "cdf": float(mass(a, y) / total),
        "sf": float(mass(y, b) / total),
        "ppf": [[q, float(quantile(q, a, b, total))] for q in QUANTILES],
    }


def extreme_case(kind, x, a, b):
    total = mass(a, b)
    if kind == "ppf":
        value = quantile(x, a, b, total, EXTREME_BISECTIONS)
        # A subnormal root is rounded to its grid in mpmath, as float() of a wider value may round it twice.
        if abs(value) < SMALLEST_NORMAL:
            return {"kind": kind, "x": x, "a": a, "b": b, "value": float(mpmath.nint(value / SMALLEST)) * SMALLEST}
    elif kind == "pdf":
        value = mpmath.exp(-mpmath.mpf(x) ** 2 / 2) / mpmath.sqrt(2 * mpmath.pi) / total
    else:
        value = (mass(a, x) if kind == "cdf" else mass(x, b)) / total
    return {"kind": kind, "x": x, "a": a, "b": b, "value": float(value)}


def tilted_moment(eta, power):
    return mpmath.quad(lambda v: v**power * mpmath.exp(eta[0] * v + eta[1] * v * v), [0, 1])


def held_case(sample, held):
    with mpmath.workdps(60):
        reach = abs((mpmath.mpf(held) - min(sample)) / (mpmath.mpf(max(sample)) - min(sample))) + 1
    # (v − c)² carries c², so the digits beyond it must hold the sample's offset from the uniform.
    with mpmath.workdps(HELD_DIGITS + 2 * int(mpmath.log10(reach))):
        least = mpmath.mpf(min(sample))
        width = mpmath.mpf(max(sample)) - least
        placed = [(mpmath.mpf(x) - least) / width for x in sample]
        centre = (mpmath.mpf(held) - least) / width
        spread = mpmath.fsum((v - centre) ** 2 for v in placed) / len(placed)
        edge = mpmath.quad(lambda v: (v - centre) ** 2, [0, 1])
        return {"sample": sample, "held": held, "finite": bool(spread < edge)}


def fit_case(sample):
    """η₂ of the exponential family's fit on the sample placed on [0, 1]: its mean and mean square matched."""
    with mpmath.workdps(40):
        least = mpmath.mpf(min(sample))
        width = mpmath.mpf(max(sample)) - least
        placed = [(mpmath.mpf(x) - least) / width for x in sample]
        first, second = (mpmath.fsum(v**k for v in placed) / len(placed) for k in (1, 2))

        def matched(e1, e2):
            mass0 = tilted_moment((e1, e2), 0)
            return [tilted_moment((e1, e2), 1) / mass0 - first, tilted_moment((e1, e2), 2) / mass0 - second]

        eta = mpmath.findroot(matched, (mpmath.mpf(0), mpmath.mpf(0)))
        return {"sample": sample, "eta2": float(eta[1]), "finite": bool(eta[1] < 0)}


def drawn_interval():
    sign = rng.choice([-1, 1])
    a = sign * 10 ** rng.uniform(*PLACE_EXPONENTS)
    if rng.random() < ACROSS_ZERO_SHARE:
        a = -(10 ** rng.uniform(-12, 0))
        return a, 10 ** rng.uniform(-12, 0)
    width = max(1.0, abs(a)) * 10 ** rng.uniform(*WIDTH_EXPONENTS)
    return a, a + width


def drawn_case():
    a, b = drawn_interval()
    if rng.random() < SUB_INTERVAL_SHARE:
        b = a + max(1.0, abs(a)) * 10 ** rng.uniform(-1, 0.5)
        y = a + (b - a) * 10 ** rng.uniform(-12, -3)
    else:
        y = a + (b - a) * rng.random()
    return (y, a, b) if a < y < b else None


def main():
    examples = [case(*row) for row in EXAMPLES]
    drawn = []
    while len(drawn) < DRAWS:
        found = drawn_case()
        if found is not None:
            drawn.append(case(*found))
    quantiles = [{"q": q, "a": a, "b": b, "ppf": float(quantile(q, a, b, mass(a, b)))} for q, a, b in PPF_EXAMPLES]
    extremes = [extreme_case(*row) for row in EXTREMES]
    fits = [fit_case(sample) for sample in FIT_SAMPLES]
    held = [held_case(sample, loc) for sample, loc in FIT_HELD]
    tail_parts = [{"x": x, "y": y, "value": float(mass(x, y) / min(1, y - x))} for x, y in TAIL_PARTS]
    log_cdfs = [{"x": x, "a": a, "b": b, "value": float(mpmath.log(mass(a, x) / mass(a, b)))} for x, a, b in LOG_CDFS]
    payload = {
        "mpmath": mpmath.__version__,
        "seed": SEED,
        "examples": examples,
        "drawn": drawn,
        "quantiles": quantiles,
        "extremes": extremes,
        "fits": fits,
        "heldFits": held,
        "tailParts": tail_parts,
        "logCdfs": log_cdfs,
    }
    FIXTURE.write_text(json.dumps(payload, indent=1) + "\n")
    count = len(examples) + len(drawn) + len(quantiles) + len(extremes) + len(fits) + len(held) + len(tail_parts) + len(log_cdfs)
    print(f"{count} cases -> {FIXTURE}")


if __name__ == "__main__":
    main()
