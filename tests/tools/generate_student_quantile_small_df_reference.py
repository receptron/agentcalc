# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for Student's t upper quantile, the t > 0 with P(T > t) = q, at a fractional ν.

At 300 bits the tail is ½·I_y(ν/2, ½), y = ν / (ν + t²), by mpmath's betainc where y < ½; elsewhere it is ½ − the mass
x^½ (1 − x)^b / (½ B(½, b)) · 2F1(b + ½, 1; 3/2; x), x = 1 − y, b = ν/2, whose terms are all positive. The root is
bisected in ln t to far past a double's digits; Python's float of an mpf rounds correctly. Draws whose root is past
ROOT_CAP are redrawn.

Writes tests/engine/fixtures/student-quantile-small-df-reference.json, which tests/engine/test_studentQuantileSmallDf.ts
compares the engine's t quantile against.
Regenerate with:  MPLBACKEND=Agg uv run --with mpmath==1.3.0 python -I tests/tools/generate_student_quantile_small_df_reference.py
"""

import json
import random
import sys
from pathlib import Path

import mpmath

SEED = 152
PRECISION_BITS = 300
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "student-quantile-small-df-reference.json"
HALF = mpmath.mpf(1) / 2
# ν spread evenly in its logarithm over the fractional range the engine polishes, and q over the tail's range.
FREEDOM_EXPONENTS = (-5, 0)
TAIL_RANGE = (0.001, 0.5)
DRAWS = 60
ROOT_CAP = 1e300
BISECTIONS = 400
# #152's examples (ν, q), and the re-measured ones in its claim comment.
EXAMPLES = [(1e-5, 0.49999), (1e-5, 0.4999), (1e-3, 0.4), (1e-3, 0.25), (1e-2, 0.4), (0.01, 0.1), (0.002, 0.2)]
# Roots a few units past the doubling that the rounded tail stops at, and roots just either side of the largest double,
# whose rounded tail there reads the wrong side. A root past it is written as "past".
# Then adjacent q whose roots the residual from P(T ≤ t) could place on one side only, and a far t at a small ν.
BOUNDARIES = [
    (0.8, 0.17019427831956646),
    (0.001, 0.2496567295939512),
    (0.002, 0.1199942005314541),
    (0.003, 0.05881932731455953),
    (0.265, 8.58013869597108e-13),
    (0.265, 8.580138695971081e-13),
    (0.1, 1e-15),
    (0.882, 5.915260930833947e-272),
    (0.882, 5.915260930833948e-272),
]
# Adjacent levels whose critical values the residual from P(T ≤ t) could place on one side only; the tail
# (1 − level)/2 is formed at full precision.
CRITICALS = [(0.00008317637711026709, 4.547473508864648e-13), (0.00008317637711026709, 4.547473508864649e-13)]
LARGEST_DOUBLE = sys.float_info.max
# Residuals where the measure is ½ less the other series: Codex's round-4 mass at ν = 2⁻²⁶, masses at the capped
# search's top doubling and at the largest double, then drawn masses past √ν and tails below it, each target the
# measure rounded. (ν, t, target or None, falling)
POLISH_FROM_DF = 2.0**-26
BRACKET_CAP = 2.0**1023
COMPLEMENTED = [(POLISH_FROM_DF, 2.0**-13, 6.5667448664548565e-9, False)] + [
    (df, t, None, False) for df in (POLISH_FROM_DF, 1e-5, 0.01) for t in (BRACKET_CAP, LARGEST_DOUBLE)
]
COMPLEMENTED_DRAWS = 40
# Masses at ν = 2⁻²⁶ just past √ν whose rounded target is so close to the measure that the residual cannot tell the side.
UNCERTAIN_ROWS = 2
UNCERTAIN_SEARCH = 20000
RELATIVE_RESIDUAL_ERROR = mpmath.mpf(2) ** -86
# Levels whose capped critical value's side of the cap is read where the residual cannot tell it: Codex's round-5 level,
# whose root is just past the cap, and a level a little below it, whose root is below. (level, ν)
CAP_SIDE_LEVEL = 1.0710802328657323e-5
CAP_SIDE_DF = 1.4901161193957747e-8
CAP_SIDES = [(CAP_SIDE_LEVEL, CAP_SIDE_DF), (CAP_SIDE_LEVEL * (1 - 2.0**-40), CAP_SIDE_DF)]
# Two-sided p whose halves are the same double: Codex's round-6 p, whose half rounds up to the smallest normal double,
# and the next p up, whose half is exact. The root is that of the exact half, mpf(p) / 2.
HALF_DF = 0.9974075034014024
HALVES = [2.0**-1021 - sys.float_info.min * sys.float_info.epsilon, 2.0**-1021]
# Subnormal targets read at their power-of-two scale: #470's one- and two-tailed rows, whose roots sit by the largest
# double, #469's adjacent p either side of the smallest normal double, and a subnormal q at a large ν that the scaled
# search answers exactly. (kind, p, ν); a two-tailed p's target is p / 2.
SCALED_TARGETS = [
    ("upper", 7.319422587321e-309, 0.998),
    ("upper", 3.60002525430521e-309, 0.999),
    ("twoTail", 2.9763115311853123e-308, 0.997),
    ("twoTail", 2.8725645822991966e-308, 0.99705),
    ("upper", 2.225073858507201e-308, 0.99648),
    ("upper", 2.2250738585072014e-308, 0.99648),
    ("twoTail", 4.450147717014402e-308, 0.998),
    ("twoTail", 4.450147717014403e-308, 0.998),
    ("upper", 2.2250738585072e-308, 270.0),
]
# #469's adjacent levels either side of where the critical value's closed form takes over from the search. (ν, level)
CLOSED_FORM_LEVELS = [(0.05, 1.0762927250509018e-10), (0.05, 1.076292725050902e-10), (0.9, 9.786973160383301e-10), (0.5, 1e-12)]

# A level by twice the smallest normal double, whose half rounds, where the mass is linear in t: the root is
# level / (2 f(0)) = level·√ν·B(ν/2, ½)/2 to far below a unit. (ν, level)
LINEAR_LEVELS = [(0.0686, 2.0**-1021 - sys.float_info.min * sys.float_info.epsilon)]
# Scaled quantiles whose unscaled root is just past the largest double, or just below it, while the scaled one is a
# double: Codex's round-7 DIST cases. The root is bisected up to twice the largest double. (ν, p, scale)
# Then Codex's round-8 pair either side of where the polish step's reach hands over to the logarithm.
SCALED_REACHES = [
    (0.99651, 2.106941939472862e-308, 0.99999999999999),
    (0.9965, 2.1219457997479273e-308, 0.5),
    (0.9965, 2.121945799747928e-308, 0.5),
    (0.9965, 2.121945797778628e-308, 0.99),
    (0.9965, 2.1219457977786286e-308, 0.99),
]
# Adjacent BAYES.NORMAL levels either side of where the linear critical value turns subnormal, at 2αn = 0.098. (ν, level)
POSTERIOR_LINEAR_LEVELS = [(0.098, 6.53217351575797e-309), (0.098, 6.532173515757973e-309)]
# #151's tails whose roots are past 2^1023: one still a double, one past the largest double. (q, ν)
PAST_BRACKET_TAILS = [(0.49999999999999994, 2.0**-53 / 732), (1e-146, 0.24)]

mpmath.mp.prec = PRECISION_BITS
rng = random.Random(SEED)


def upper_tail(t, df):
    """P(T > t) for t > 0."""
    y = df / (df + t * t)
    b = df / 2
    if y < HALF:
        return HALF * mpmath.betainc(b, HALF, 0, y, regularized=True)
    x = 1 - y
    front = mpmath.sqrt(x) * y**b / (HALF * mpmath.beta(HALF, b))
    return HALF - HALF * front * mpmath.hyp2f1(b + HALF, 1, mpmath.mpf(3) / 2, x)


def quantile(q, df, cap=ROOT_CAP):
    """The t > 0 with P(T > t) = q, bisected in ln t, or None where it is past cap."""
    q = mpmath.mpf(q)
    df = mpmath.mpf(df)
    low, high = mpmath.log(mpmath.mpf(10) ** -300), mpmath.log(mpmath.mpf(cap))
    if upper_tail(mpmath.exp(high), df) > q:
        return None
    for _ in range(BISECTIONS):
        middle = (low + high) / 2
        if upper_tail(mpmath.exp(middle), df) > q:
            low = middle
        else:
            high = middle
    return mpmath.exp((low + high) / 2)


def row(df, q):
    root = quantile(q, df)
    return None if root is None else {"df": df, "q": q, "t": float(root)}


def drawn_rows():
    rows = []
    while len(rows) < DRAWS:
        df = 10 ** rng.uniform(*FREEDOM_EXPONENTS)
        found = row(df, rng.uniform(*TAIL_RANGE))
        if found is not None:
            rows.append(found)
    return rows


def boundary_row(df, q):
    root = quantile(q, df, LARGEST_DOUBLE)
    return {"df": df, "q": q, "past": True} if root is None else {"df": df, "q": q, "t": float(root)}


def critical_row(df, level):
    return {"df": df, "level": level, "t": float(quantile((1 - mpmath.mpf(level)) / 2, df))}


def measure(t, df, falling):
    tail = upper_tail(mpmath.mpf(t), mpmath.mpf(df))
    return tail if falling else HALF - tail


def complemented_row(df, t, target, falling):
    exact = measure(t, df, falling)
    target = float(exact) if target is None else target
    return {"df": df, "t": t, "target": target, "falling": falling, "excess": float(exact / target - 1)}


def drawn_complemented():
    rows = []
    for _ in range(COMPLEMENTED_DRAWS):
        df = 2 ** rng.uniform(-26, 0)
        falling = rng.random() < HALF
        exponent = -rng.uniform(0, 60) if falling else rng.uniform(0, 1000)
        rows.append(complemented_row(df, min(float(mpmath.sqrt(df) * mpmath.mpf(2) ** exponent), LARGEST_DOUBLE), None, falling))
    return rows


def uncertain_rows():
    rows = []
    for _ in range(UNCERTAIN_SEARCH):
        found = complemented_row(POLISH_FROM_DF, float(mpmath.sqrt(POLISH_FROM_DF)) * rng.uniform(1, 4), None, False)
        if abs(found["excess"]) < RELATIVE_RESIDUAL_ERROR * HALF / found["target"] / 4:
            rows.append(found)
        if len(rows) == UNCERTAIN_ROWS:
            return rows
    raise AssertionError("no uncertain residual found")


def cap_side_row(level, df):
    """Whether the capped critical value's root is past the cap: the mass there below level / 2."""
    return {"level": level, "df": df, "past": bool(measure(BRACKET_CAP, df, False) < mpmath.mpf(level) / 2)}


def half_row(p):
    return {"p": p, "df": HALF_DF, "t": float(quantile(mpmath.mpf(p) / 2, HALF_DF, LARGEST_DOUBLE))}


def linear_critical_row(df, level):
    v = mpmath.mpf(df)
    return {"df": df, "level": level, "t": float(mpmath.mpf(level) * mpmath.sqrt(v) * mpmath.beta(v / 2, HALF) / 2)}


def scaled_target_row(kind, p, df):
    target = mpmath.mpf(p) / (2 if kind == "twoTail" else 1)
    root = quantile(target, df, LARGEST_DOUBLE)
    found = {"kind": kind, "p": p, "df": df}
    return {**found, "past": True} if root is None else {**found, "t": float(root)}


def scaled_reach_row(df, p, scale):
    root = quantile(mpmath.mpf(p), df, 2 * mpmath.mpf(LARGEST_DOUBLE))
    return {"df": df, "p": p, "scale": scale, "value": float(-root * mpmath.mpf(scale))}


def main():
    examples = [found for found in (row(df, q) for df, q in EXAMPLES) if found is not None]
    assert len(examples) == len(EXAMPLES), "an example's root is past ROOT_CAP"
    boundaries = [boundary_row(df, q) for df, q in BOUNDARIES]
    # Drawn first, so the rows drawn before the complemented groups came in are unchanged.
    drawn = drawn_rows()
    criticals = [critical_row(df, level) for df, level in CRITICALS]
    complemented = [complemented_row(*spec) for spec in COMPLEMENTED] + drawn_complemented()
    groups = {"examples": examples, "drawn": drawn, "boundaries": boundaries, "criticals": criticals, "complemented": complemented}
    sides = [cap_side_row(level, df) for level, df in CAP_SIDES]
    assert [row["past"] for row in sides] == [True, False], "the cap-side rows lost their sides"
    assert HALVES[0] / 2 == HALVES[1] / 2 and HALVES[0] < HALVES[1], "the two-sided p no longer share a half"
    halves = [half_row(p) for p in HALVES]
    scaled = [scaled_target_row(*spec) for spec in SCALED_TARGETS]
    closed = [critical_row(df, level) for df, level in CLOSED_FORM_LEVELS]
    past_bracket = [boundary_row(df, q) for q, df in PAST_BRACKET_TAILS]
    tails = {"uncertain": uncertain_rows(), "capSides": sides, "halves": halves, "scaledTargets": scaled, "closedFormCriticals": closed}
    tails["pastBracketTails"] = past_bracket
    tails["linearCriticals"] = [linear_critical_row(df, level) for df, level in LINEAR_LEVELS]
    tails["scaledReaches"] = [scaled_reach_row(*spec) for spec in SCALED_REACHES]
    tails["posteriorLinearCriticals"] = [linear_critical_row(df, level) for df, level in POSTERIOR_LINEAR_LEVELS]
    FIXTURE.write_text(json.dumps({**groups, **tails}, indent=2) + "\n")


if __name__ == "__main__":
    main()
