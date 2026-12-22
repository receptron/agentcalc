# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers, in units of the smallest double, for probabilities a caller scales by a power of 2 where the
answer is subnormal: a two-sided t p, P(|T| > t); twice the smaller F tail; McNemar's exact p, twice a binomial lower
tail at ½; and the t mass between 0 and a subnormal t, ½·I_x(½, ν/2). Each was the rounded tail scaled afterwards,
rounded twice; the inputs are ones where that landed a unit away. Answers by mpmath at 400 bits; the small binomial
sums are exact; the large-shape rows (F with even degrees of freedom, a large McNemar) are binomial sums at that precision,
cut where the terms fall below 2^-200 of the sum, checking the beta's expansion about its mean against a naive scaled retry
(main already agrees there; a retry rounding its products on the subnormals' grid does not).
Twice a normal tail is erfc(z/√2).

Writes tests/engine/fixtures/scaled-tail-once-reference.json, which tests/engine/test_scaledTailOnce.ts compares
the callers against. Regenerate with:  uv run tests/tools/generate_scaled_tail_once_reference.py
"""

import json
from fractions import Fraction
from math import comb
from pathlib import Path

import mpmath

PRECISION_BITS = 400
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "scaled-tail-once-reference.json"
SMALLEST = mpmath.mpf(2) ** -1074
HALF = mpmath.mpf(1) / 2
# (t, ν) for P(|T| > t), (x, d1, d2) for the F tails, (smaller count, discordant pairs) for McNemar, (t, ν) for the mass.
TWO_SIDED_T = [(1.7568327369052262e100, 3.1270523611084635), (5.251566230824471e228, 1.367201345183894), (1e105, 3)]
# The last pair is one ratio both ways round, where the unscaled lower front was taken as vanished before doubling.
F_TAILS = [
    (1.3425322666294354e-49, 13, 29),
    (1.4491327847273302e-128, 5, 29),
    (6.7553418410918395e44, 29, 14),
    (8.666545378453628e-217, 3, 2),
    (1 / 8.666545378453628e-217, 2, 3),
]
MCNEMAR = [(2, 1085), (3, 1091)]
# z for twice the normal upper tail, erfc(z/√2), the t's tail past LARGE_DF.
DOUBLED_NORMAL = [38.00001, 38.2]
# Shapes large enough for the beta's expansion about its mean: (x, d1, d2) with even d's, and McNemar's counts.
LARGE_SHAPE_F = [(0.9701083697497525, 16000000, 4000000), (1 / 0.9701083697497525, 4000000, 16000000)]
LARGE_SHAPE_MCNEMAR = [(972816, 972816 + 1027185)]
# Binomial terms past this share of the sum are dropped.
SUM_RELATIVE = mpmath.mpf(2) ** -200
# The first is below the central-mass bound of ν, whose mass takes the other beta route.
CENTRAL_MASS = [(1e-314, 0.01), (8.1559192e-316, 0.24876370662673802), (1.61095650257e-313, 1.9666723738015859), (2.35060764653e-313, 9.185144686393603)]


def units(value):
    return float(value / SMALLEST)


def two_sided_t(t, df):
    t, df = mpmath.mpf(t), mpmath.mpf(df)
    return {"t": float(t), "df": float(df), "units": units(mpmath.betainc(df / 2, HALF, 0, df / (df + t * t), regularized=True))}


def f_tails(x, d1, d2):
    x = mpmath.mpf(x)
    share = d1 * x / (d1 * x + d2)
    lower = mpmath.betainc(mpmath.mpf(d1) / 2, mpmath.mpf(d2) / 2, 0, share, regularized=True)
    upper = mpmath.betainc(mpmath.mpf(d2) / 2, mpmath.mpf(d1) / 2, 0, d2 / (d1 * x + d2), regularized=True)
    return {"x": float(x), "d1": d1, "d2": d2, "units": units(2 * min(lower, upper))}


def mcnemar(smaller, discordant):
    tail = Fraction(sum(comb(discordant, i) for i in range(smaller + 1)), 2**discordant)
    return {"smaller": smaller, "discordant": discordant, "units": float(2 * tail * 2**1074)}


def binomial_tail_from(n, k, p, step):
    """Σ C(n, i) p^i (1 − p)^(n − i) from i = k in direction `step` (−1 down, +1 up), where the terms fall that way."""
    log_term = mpmath.loggamma(n + 1) - mpmath.loggamma(k + 1) - mpmath.loggamma(n - k + 1) + k * mpmath.log(p) + (n - k) * mpmath.log(1 - p)
    term, total, i = mpmath.exp(log_term), mpmath.mpf(0), k
    while term > SUM_RELATIVE * total or total == 0:
        total += term
        ratio = (i * (1 - p)) / ((n - i + 1) * p) if step < 0 else ((n - i) * p) / ((i + 1) * (1 - p))
        term, i = term * ratio, i + step
    return total


def large_shape_f(x, d1, d2):
    """Twice the smaller F tail with even d's: I_s(a, b) = P(Bin(a + b − 1, s) ≥ a), s = d1·x/(d1·x + d2)."""
    a, b, x = d1 // 2, d2 // 2, mpmath.mpf(x)
    n, share = a + b - 1, d1 * x / (d1 * x + d2)
    smaller = binomial_tail_from(n, a, share, 1) if a > n * share else binomial_tail_from(n, a - 1, share, -1)
    return {"x": float(x), "d1": d1, "d2": d2, "units": units(2 * smaller)}


def large_shape_mcnemar(smaller, discordant):
    tail = binomial_tail_from(discordant, smaller, HALF, -1)
    return {"smaller": smaller, "discordant": discordant, "units": units(2 * tail)}


def doubled_normal(z):
    return {"z": z, "units": units(mpmath.erfc(mpmath.mpf(z) / mpmath.sqrt(2)))}


def central_mass(t, df):
    t, df = mpmath.mpf(t), mpmath.mpf(df)
    return {"t": float(t), "df": float(df), "units": units(HALF * mpmath.betainc(HALF, df / 2, 0, t * t / (df + t * t), regularized=True))}


def main():
    mpmath.mp.prec = PRECISION_BITS
    payload = {
        "twoSidedT": [two_sided_t(*row) for row in TWO_SIDED_T],
        "fTails": [f_tails(*row) for row in F_TAILS] + [large_shape_f(*row) for row in LARGE_SHAPE_F],
        "mcnemar": [mcnemar(*row) for row in MCNEMAR] + [large_shape_mcnemar(*row) for row in LARGE_SHAPE_MCNEMAR],
        "doubledNormal": [doubled_normal(z) for z in DOUBLED_NORMAL],
        "centralMass": [central_mass(*row) for row in CENTRAL_MASS],
    }
    FIXTURE.write_text(json.dumps(payload, indent=1) + "\n")
    print(json.dumps(payload))


if __name__ == "__main__":
    main()
