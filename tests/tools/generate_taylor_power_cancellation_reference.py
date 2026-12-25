# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference Taylor coefficients at 0 for tests/engine/test_taylorPowerCancellation.ts: a(x)^r for a polynomial a whose
start a_0 is tiny beside its later coefficients, where Miller's recurrence
p_k = sum_j ((r+1)j - k) a_j p_(k-j) / (k a_0) sums terms of both signs, far larger than p_k * k * a_0, that cancel.

FIXED holds the issue's formula; the rest are drawn from SEED, with r a whole number from 2 to 5 or a half or quarter
between them, and each coefficient a double of at most 15 significant digits, so the formula's literals are exactly
those doubles. Each series is worked in mpmath at PRECISION_DIGITS digits by Miller's recurrence and rounded to a
double; a coefficient past the largest double or below the normal doubles is written as null.

Writes tests/engine/fixtures/taylor-power-cancellation-reference.json.
Regenerate with:  uv run tests/tools/generate_taylor_power_cancellation_reference.py && yarn format
"""

import json
import random
from pathlib import Path

import mpmath

PRECISION_DIGITS = 1500
mpmath.mp.dps = PRECISION_DIGITS
SEED = 651
DRAWN = 150
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "taylor-power-cancellation-reference.json"
SMALLEST_NORMAL = mpmath.mpf(2) ** -1022
LARGEST = mpmath.mpf(2) ** 1024
POWERS = [2, 3, 4, 5, 2.5, 3.5, 2.25, 0.5, 1.5]

FIXED = [
    ("POWER(5*2^(-293)+7*2^(111)*x+5*2^(-51)*x^2,2)", [5 * mpmath.mpf(2) ** -293, 7 * mpmath.mpf(2) ** 111, 5 * mpmath.mpf(2) ** -51], 2, 4),
]


def power_series(a, r, length):
    a = a + [mpmath.mpf(0)] * (length - len(a))
    p = [a[0] ** r]
    for k in range(1, length):
        p.append(mpmath.fsum(((r + 1) * j - k) * a[j] * p[k - j] for j in range(1, k + 1)) / (k * a[0]))
    return p


def fifteen_digits(value):
    return float(f"{value:.14e}")


def drawn(rng):
    order = rng.randint(2, 6)
    start = rng.randint(30, 150)
    near = lambda decades: fifteen_digits(rng.choice([-1, 1]) * rng.uniform(1, 10) * 10.0**decades)
    r = rng.choice(POWERS)
    # A whole power's series ends, so its later coefficients may be any size; a fractional one's grow like (a_j/a_0)^k,
    # so they stay within reach of the doubles at the last order.
    later = (lambda: rng.randint(-60, 60)) if r == int(r) else (lambda: -start + rng.randint(5, 280 // order))
    base = [abs(near(-start))] + [near(later()) if rng.random() < 0.7 else 0.0 for _ in range(rng.randint(1, 3))]
    if all(value == 0 for value in base[1:]):
        base[1] = near(later())
    terms = [repr(value).upper() if k == 0 else f"{repr(value).upper()}*x^{k}" for k, value in enumerate(base) if value != 0]
    return f"({'+'.join(terms)})^{r}", [mpmath.mpf(value) for value in base], r, order


def double_or_null(value):
    return float(value) if value == 0 or SMALLEST_NORMAL <= abs(value) < LARGEST else None


def record(formula, base, r, order):
    coefficients = power_series(base, mpmath.mpf(r), order + 1)
    return {"formula": f"=TAYLOR(LAMBDA(x,{formula}),0,{order})", "coefficients": [double_or_null(c) for c in coefficients]}


def main():
    rng = random.Random(SEED)
    draws = (drawn(rng) for _ in iter(int, 1))
    # A start whose power is below the normal doubles takes another route (#740).
    kept = (draw for draw in draws if draw[1][0] ** draw[2] >= SMALLEST_NORMAL)
    cases = [record(*case) for case in FIXED] + [record(*next(kept)) for _ in range(DRAWN)]
    OUT.write_text(json.dumps(cases, indent=2) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
