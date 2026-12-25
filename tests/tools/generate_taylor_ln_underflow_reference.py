# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference Taylor coefficients at 0 for tests/engine/test_taylorLnUnderflow.ts: LN(a(x)) for a polynomial a whose
start a_0 is small, and whose coefficients shrink by a large ratio, where LN's recurrence forms products j*l_j*a_(k-j) near a_0*(a_1/a_0)^k
that fall below the normal doubles before the division by a_0 lifts them back.

FIXED holds the issue's formulas; the rest are drawn from SEED, each coefficient a normal double of at most 15
significant digits, so the formula's literals are exactly those doubles and the polynomial one TAYLOR forms exactly. Each series is worked in mpmath at PRECISION_DIGITS digits by
the truncated-series recurrence for ln and rounded to a double, one below the normal doubles to its subnormal or 0; a
coefficient past the largest double is written as null.

Writes tests/engine/fixtures/taylor-ln-underflow-reference.json.
Regenerate with:  uv run tests/tools/generate_taylor_ln_underflow_reference.py && yarn format
"""

import json
import random
from pathlib import Path

import mpmath

PRECISION_DIGITS = 1200
mpmath.mp.dps = PRECISION_DIGITS
SEED = 632
DRAWN = 150
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "taylor-ln-underflow-reference.json"
LARGEST = mpmath.mpf(2) ** 1024
SMALLEST_NORMAL = 2.0**-1022
LEAST_NORMAL_DECADES = 306

FIXED = [
    ("LN(1E-100+1E-250*x)", [mpmath.mpf(1e-100), mpmath.mpf(1e-250)], 2),
    ("1E300*LN(1E-100+1E-250*x)", [mpmath.mpf(1e-100), mpmath.mpf(1e-250)], 2),
]


def ln_series(a):
    log = [mpmath.log(a[0])]
    for k in range(1, len(a)):
        log.append((a[k] - mpmath.fsum(j * log[j] * a[k - j] for j in range(1, k)) / k) / a[0])
    return log


def fifteen_digits(value):
    return float(f"{value:.14e}")


def drawn(rng):
    """a_k near a_0 * 10^(-k*ratio), or 0, so every coefficient of ln a is near 10^(-k*ratio) while the recurrence's
    products are near a_0 times that, below the normal doubles once k*ratio passes 308 less the start's decades."""
    order = rng.randint(2, 5)
    start = rng.randint(30, 210)
    ratio = rng.randint(12, 75)
    near = lambda decades: fifteen_digits(rng.choice([-1, 1]) * rng.uniform(1, 10) * 10.0**-decades)
    base = [abs(near(start)), near(start + ratio)]
    base += [near(start + k * ratio + rng.randint(-2, 2)) if rng.random() < 0.5 and start + k * ratio < LEAST_NORMAL_DECADES else 0.0 for k in range(2, order + 1)]
    base = [value if abs(value) >= SMALLEST_NORMAL else 0.0 for value in base]
    terms = [repr(value).upper() if k == 0 else f"{repr(value).upper()}*x^{k}" for k, value in enumerate(base) if value != 0]
    return f"LN({'+'.join(terms)})", [mpmath.mpf(value) for value in base], order


def finite_or_null(value):
    return float(value) if abs(value) < LARGEST else None


def record(formula, base, order):
    coefficients = ln_series(base + [mpmath.mpf(0)] * (order + 1 - len(base)))
    scale = mpmath.mpf(1e300) if formula.startswith("1E300*") else 1
    return {"formula": f"=TAYLOR(LAMBDA(x,{formula}),0,{order})", "coefficients": [finite_or_null(scale * c) for c in coefficients]}


def main():
    rng = random.Random(SEED)
    cases = [record(*case) for case in FIXED] + [record(*drawn(rng)) for _ in range(DRAWN)]
    OUT.write_text(json.dumps(cases, indent=2) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
