"""Reference values for the studentized range's upper tail across the subnormal range.

Writes tests/engine/fixtures/studentized-range-subnormal-reference.json. Each tail is from mpmath at DIGITS
digits, rounded once on the subnormal grid (to the nearest multiple of 2^-1074), for tails drawn log-uniformly
between half the smallest subnormal and the smallest normal number; draws that land outside are dropped.

- "range" cases, P(range of k standard normals > w) (infinite degrees of freedom, as NEMENYI.TEST reads it):
  the union over the k(k - 1)/2 pairs of |Z_i - Z_j| > w, so for k = 2 exactly erfc(w / 2), and for k = 3 the
  inclusion-exclusion leading term 3 erfc(w / 2). Each overlap of two pair events is at most
  P(N(0, 3/2) > w) = erfc(w / sqrt(3)) / 2, relative to erfc(w / 2) about exp(-w^2 / 12): below 1e-50 from
  w = 38 (the subnormal tails start past w = 53), far below the rounding that decides a case. (mpmath's quad over the double
  integral was tried and is off in the 14th digit here, which a correctly rounded subnormal can see.)
- "studentized" cases, P(Q > sqrt(2) t) for k = 2 and df degrees of freedom: P(|T_df| > t), the regularized
  incomplete beta I_{df / (df + t^2)}(df / 2, 1 / 2).

A case is exact where the true tail is further from a halfway point than its kind's margin of itself, so no
error the engine is allowed can round it the other way; the test holds those to the correctly rounded value
and the rest to a unit and a relative tolerance.

Run with: uv run --with mpmath python3 tests/tools/generate_studentized_range_subnormal_reference.py && yarn prettier --write tests/engine/fixtures/studentized-range-subnormal-reference.json
"""

import json
import math
import random
from pathlib import Path

import mpmath as mp

SEED = 47
DIGITS = 50
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "studentized-range-subnormal-reference.json"
LOWEST_BITS = -1075
NORMAL_BITS = -1022
SUBNORMAL_BITS = 1074
# Ten times the relative tolerance the test allows for each kind (the inner integral asks for more digits).
EXACT_MARGIN = {"range": 1e-11, "studentized": 1e-8}
RANGE_GROUPS = [2, 3]
STUDENTIZED_DEGREES = [2, 3, 5, 10]
# Draws per setting: a finite-df tail in this range takes seconds (its quadrature's pieces are subnormal before the
# lift), so it gets few.
DRAWS = {"range": 25, "studentized": 2}
# The issue's cases: NEMENYI.TEST over 1,481 blocks of [1, 2] (q = sqrt(2962)), and GAMESHOWELL.TEST's |T| = 4.5e161 on 2 df.
ISSUE_CASES = [("range", 2, None, math.sqrt(2962)), ("studentized", 2, 2, 4.5e161)]


# Below this w an overlap of two pair events could reach the 1e-50 the k = 3 leading term is trusted to.
OVERLAP_FREE_FROM = 38


def range_tail(k, w):
    w = mp.mpf(w)
    assert k == 2 or w > OVERLAP_FREE_FROM
    return k * (k - 1) / 2 * mp.erfc(w / 2)


def studentized_tail(df, t):
    df, t = mp.mpf(df), mp.mpf(t)
    return mp.betainc(df / 2, mp.mpf(1) / 2, 0, df / (df + t * t), regularized=True)


def tail(kind, k, df, x):
    mp.mp.dps = DIGITS
    return range_tail(k, x) if kind == "range" else studentized_tail(df, x)


def range_guess(k, log_tail):
    """erfc(w/2) ~ exp(-w^2/4) / ((w/2) sqrt(pi)), times the k(k-1)/2 pairs: a few fixed-point steps on w / 2."""
    target = -log_tail + mp.log(k * (k - 1) / 2)
    half = mp.sqrt(target)
    for _ in range(8):
        half = mp.sqrt(target - mp.log(half * mp.sqrt(mp.pi)))
    return float(2 * half)


def studentized_guess(df, log_tail):
    """P(|T| > t) ~ c t^-df for a large t, c read off at one large t."""
    mp.mp.dps = DIGITS
    far = mp.mpf(10) ** 60
    log_c = mp.log(studentized_tail(df, far)) + df * mp.log(far)
    return float(mp.exp((log_c - log_tail) / df))


def case(kind, k, df, x):
    units = tail(kind, k, df, x) * mp.mpf(2) ** SUBNORMAL_BITS
    to_halfway = abs(units - mp.floor(units) - mp.mpf(0.5))
    expected = math.ldexp(int(mp.nint(units)), -SUBNORMAL_BITS)
    return {"kind": kind, "k": k, "df": df, "x": x, "expected": expected, "exact": bool(to_halfway > EXACT_MARGIN[kind] * units)}


def drawn_cases(rng, kind, settings):
    low, high = float(mp.log(mp.mpf(2) ** LOWEST_BITS)), float(mp.log(mp.mpf(2) ** NORMAL_BITS))
    for k, df in settings:
        for _ in range(DRAWS[kind]):
            log_tail = rng.uniform(low, high)
            x = range_guess(k, log_tail) if kind == "range" else studentized_guess(df, log_tail)
            if mp.mpf(2) ** LOWEST_BITS < tail(kind, k, df, x) < mp.mpf(2) ** NORMAL_BITS:
                yield case(kind, k, df, x)


def main():
    rng = random.Random(SEED)
    cases = [case(kind, k, df, x) for kind, k, df, x in ISSUE_CASES]
    cases += list(drawn_cases(rng, "range", [(k, None) for k in RANGE_GROUPS]))
    cases += list(drawn_cases(rng, "studentized", [(2, df) for df in STUDENTIZED_DEGREES]))
    OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")


if __name__ == "__main__":
    main()
