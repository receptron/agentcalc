# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for truncnorm, the standard normal cut to [a, b], where Φ(b) − Φ(a) cancels.

At 400 bits the mass of [lo, hi] is Q(lo) − Q(hi) on a half-line, Q(x) = erfc(x/√2)/2, and 1 − Q(−a) − Q(b) across 0,
so a narrow interval keeps its digits. The CDF and SF at y are the masses of [a, y] and [y, b] over that of [a, b], the
PDF φ(y) over it, and the quantile at q is bisected in y over [a, b] to far past a double's digits. Python's float of
an mpf rounds correctly, and every input is a double.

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


def upper(x):
    return mpmath.erfc(mpmath.mpf(x) * ROOT_HALF) / 2


def mass(lo, hi):
    """Φ(hi) − Φ(lo) without cancellation."""
    if lo >= 0:
        return upper(lo) - upper(hi)
    if hi <= 0:
        return upper(-hi) - upper(-lo)
    return 1 - upper(-lo) - upper(hi)


def quantile(q, a, b, total):
    target = mpmath.mpf(q) * total
    low, high = mpmath.mpf(a), mpmath.mpf(b)
    for _ in range(BISECTIONS):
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
    payload = {"mpmath": mpmath.__version__, "seed": SEED, "examples": examples, "drawn": drawn, "quantiles": quantiles}
    FIXTURE.write_text(json.dumps(payload, indent=1) + "\n")
    print(f"{len(examples) + len(drawn) + len(quantiles)} cases -> {FIXTURE}")


if __name__ == "__main__":
    main()
