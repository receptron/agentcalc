# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for BAYES.NORMAL where its t critical value is near, at or past the cap its quantile search stops at.

Writes tests/engine/fixtures/bayes-normal-far-critical-reference.json, which tests/engine/test_normalPosteriorFarReach.ts
compares the engine against. Each half-width is the t critical value with P(|T| > t) = 1 − level, the regularized
incomplete beta inverted on ln t at 400 bits from the exact level (never from a rounded (1 − level)/2), times
√(βn/(αn·κn)) from the posterior's doubles. Each case says where that exact t lies: "past" the cap by more than the
log's rounding margin, "near" it, or "below" it; the suite decides from that, not from the engine's own log, which
answer it expects. The cases:
- the issues' formulas (#304's, #306's and its review's), and a level whose 1 − level rounds to 1;
- pairs straddling the cap just outside the margin, at degrees of freedom where the search below it was sampled
  accurate; those are also checked against mpmath;
- a seeded sample near and away from the cap across degrees of freedom, levels and shapes;
- the overflow edge of the log route: inputs inside the edge band, pinned at the answers the engine gives, and inputs
  just outside it on both sides, which must answer by the side they are on.
Regenerate with:  uv run tests/tools/generate_bayes_far_critical_reference.py
"""

import json
import math
import random
from pathlib import Path

import mpmath as mp

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "bayes-normal-far-critical-reference.json"
PRECISION_BITS = 400
LARGEST = mp.mpf(2) ** 1024 - mp.mpf(2) ** 971
LARGEST_UNIT = mp.mpf(2) ** 971
THRESHOLD = LARGEST + LARGEST_UNIT / 2
SEARCH_CAP = mp.mpf(2) ** 1023
# The engine's LOG_ROUNDING_MARGIN: within it of ln(cap) the engine leaves the decision to its search.
LOG_MARGIN = 1e-11
SMALLEST_NORMAL = 2.2250738585072014e-308
LARGEST_SHAPE_LOG = 690


def log_two_tail(u, df):
    """ln P(|T| > e^u) at df degrees of freedom."""
    return mp.log(mp.betainc(df / 2, mp.mpf(1) / 2, 0, df / (df + mp.exp(2 * u)), regularized=True))


def log_critical(level, df):
    """ln t with P(|T| > t) = 1 − level, solved on ln t."""
    df, target = mp.mpf(df), mp.log1p(-mp.mpf(level))
    start = max(-target / df + mp.log(df) / 2, mp.mpf(1))
    return mp.findroot(lambda u: log_two_tail(u, df) - target, start)


def sheet_number(value):
    """`value` as the formula parser reads it back: to 15 significant digits."""
    return float("%.15g" % value)


def place(log_t):
    distance = log_t - mp.log(SEARCH_CAP)
    if distance > LOG_MARGIN:
        return "past"
    return "below" if distance < -LOG_MARGIN else "near"


def log_reach(prior, level):
    _, kappa, alpha, beta = (mp.mpf(v) for v in prior)
    return log_critical(level, 2 * alpha) + (mp.log(beta) - mp.log(alpha) - mp.log(kappa)) / 2


def log_magnitude(prior, level):
    """|ln t| + (|ln β| + |ln α| + |ln κ|)/2: the size of the logs the engine adds, whose rounding sets the edge band."""
    _, kappa, alpha, beta = prior
    shapes = sum(abs(math.log(v)) for v in (kappa, alpha, beta))
    return float(abs(log_critical(level, 2 * mp.mpf(alpha)))) + shapes / 2


def blank_formula(prior, level):
    return "=BAYES.NORMAL(A1:A2, %s, %s)" % (", ".join(repr(float(v)) for v in prior), repr(level)), [[""], [""]]


def answer_case(prior, level, accurate=False, expected_reach=None):
    """A blank-data case: the prior is the posterior, its interval ±the half-width."""
    assert all(sheet_number(v) == v for v in (*prior, level)), (prior, level)
    log_t = log_critical(level, 2 * mp.mpf(prior[2]))
    reach = mp.exp(log_reach(prior, level)) if expected_reach is None else expected_reach
    assert reach <= LARGEST, reach
    formula, rows = blank_formula(prior, level)
    case = {"formula": formula, "data": rows, "prior": list(prior), "level": level, "place": place(log_t)}
    return {**case, "accurate": accurate, "expected": [*map(float, prior), -float(reach), float(reach)]}


def error_case(prior, level, error="#NUM!"):
    formula, rows = blank_formula(prior, level)
    return {"formula": formula, "data": rows, "error": error}


def switch_level(df):
    """The level at which the critical value is the search's cap."""
    return 1 - mp.exp(log_two_tail(mp.log(SEARCH_CAP), mp.mpf(df)))


def straddle_cases(df):
    alpha = df / 2
    prior = (0.0, 1.0, alpha, alpha * SWITCH_SCALE_SQUARED)
    switch = switch_level(df)
    below, above = (sheet_number(float(switch * (1 + side * SWITCH_SLACK))) for side in (-1, 1))
    cases = [answer_case(prior, below, accurate=True), answer_case(prior, above, accurate=True)]
    assert [case["place"] for case in cases] == ["below", "past"], cases
    return cases


def shapes_for(alpha, log_t, log_reach_target, rng):
    """κ and β (15 digits) with ln t + ln √(β/(α·κ)) near the target, each a normal double; None if there are none."""
    difference = 2 * (log_reach_target - log_t) + math.log(alpha)
    low, high = max(-LARGEST_SHAPE_LOG, -LARGEST_SHAPE_LOG - difference), min(LARGEST_SHAPE_LOG, LARGEST_SHAPE_LOG - difference)
    if low >= high:
        return None
    log_kappa = rng.uniform(low, high)
    return sheet_number(math.exp(log_kappa)), sheet_number(math.exp(log_kappa + difference))


def sampled_case(rng):
    """One seeded draw: degrees of freedom across the decades the cap is reachable at, t near or away from the cap."""
    alpha = sheet_number(10 ** rng.uniform(-20, math.log10(SAMPLE_LARGEST_ALPHA)))
    df = 2 * mp.mpf(alpha)
    near = rng.random() < SAMPLE_NEAR_SHARE
    offset = rng.choice([-1, 1]) * (10 ** rng.uniform(-16, -3) if near else rng.uniform(1, 690))
    level = sheet_number(float(1 - mp.exp(log_two_tail(mp.log(SEARCH_CAP) + offset, df))))
    if not 0 < level < 1:
        return None
    log_t = log_critical(level, df)
    if abs(abs(log_t - mp.log(SEARCH_CAP)) - LOG_MARGIN) < LOG_MARGIN / 2:
        return None
    shapes = shapes_for(alpha, float(log_t), rng.uniform(-200, 200), rng)
    return None if shapes is None else answer_case((0.0, shapes[0], alpha, shapes[1]), level)


def sampled_cases():
    rng = random.Random(SAMPLE_SEED)
    cases = []
    while len(cases) < SAMPLE_COUNT:
        case = sampled_case(rng)
        if case is not None:
            cases.append(case)
    return cases


def edge_tolerance_units(prior, level):
    return EDGE_UNITS_PER_LOG_MAGNITUDE * log_magnitude(prior, level)


def edge_pin(prior, level, answer):
    """An input inside the edge band, pinned at what the engine answers: finite past the threshold, #NUM! below it."""
    units = (mp.exp(log_reach(prior, level)) - THRESHOLD) / LARGEST_UNIT
    assert abs(units) <= edge_tolerance_units(prior, level), (prior, level, units)
    assert log_critical(level, 2 * mp.mpf(prior[2])) > mp.log(SEARCH_CAP)
    if answer != "finite":
        assert units < 0, units
        return error_case(prior, level, answer)
    assert units > 0, units
    return answer_case(prior, level, expected_reach=LARGEST)


def outside_edge_cases(alpha, level, beta):
    """κ putting the half-width just outside the edge band on each side: finite below it, #NUM! past it."""
    log_t = log_critical(level, 2 * mp.mpf(alpha))
    kappa_at = lambda units: sheet_number(float(mp.mpf(beta) / mp.mpf(alpha) * (mp.exp(log_t) / (THRESHOLD + units * LARGEST_UNIT)) ** 2))
    band = edge_tolerance_units((0.0, kappa_at(0), alpha, beta), level) + EDGE_OUTSIDE_UNITS
    below, past = ((0.0, kappa_at(side * band), alpha, beta) for side in (-1, 1))
    assert mp.exp(log_reach(below, level)) < THRESHOLD - band * LARGEST_UNIT / 2 and mp.exp(log_reach(past, level)) > THRESHOLD + band * LARGEST_UNIT / 2
    return [answer_case(below, level), error_case(past, level)]


ISSUE_CASES = [
    ((0.0, 1e100, 0.002, 1e-300), 0.95),
    ((0.0, 1.0, 0.002, 2e-103), 0.95),
    ((0.0, 1.0, 6e-17, 6e-217), 1e-13),
    ((0.0, 1.0, 7.5875e-20, 7.5875e-120), 1.2e-16),
    ((0.0, 1.0, 8e-20, 8e-120), 1.2e-16),
    # t just past the cap where 1 − level rounds to 1, and just below it where it does not.
    ((0.0, 1.0, 6e-21, 6e-121), 8.79260883653913e-18),
    ((0.0, 1.0, 1.63e-19, 1.63e-119), 2.38327648903399e-16),
]
# A level so small that 1 − level rounds to 1, where the search's tail is ½ and its critical value 0.
ROUNDED_AWAY_CASES = [((0.0, 1.0, 1.83e-20, 1.83e-200), 3e-17)]
# Degrees of freedom at which the search's answers just below the cap were sampled within the suite's tolerance; at
# smaller ones the search's rounded tail (1 − level)/2 moves the critical value by more.
SWITCH_DFS = [0.02, 0.004, 0.001, 1e-4]
SWITCH_SLACK = 1e-9
SWITCH_SCALE_SQUARED = 1e-200
SAMPLE_SEED = 306
SAMPLE_COUNT = 120
SAMPLE_NEAR_SHARE = 0.7
SAMPLE_LARGEST_ALPHA = 0.026
# The log route's finite-or-#NUM! decision follows its logs' rounding: within this many units in the last place of the
# largest double of the overflow threshold per unit of log magnitude (|ln t| + (|ln β| + |ln α| + |ln κ|)/2) it may go
# either way. Each log rounds to half a unit of its own magnitude, so the band grows with them.
EDGE_UNITS_PER_LOG_MAGNITUDE = 2
EDGE_OUTSIDE_UNITS = 100
EDGE_PINS = [
    ((0.0, 2.03309322517746e241, 7.5e-20, 1e-300), 2e-16, "finite"),
    ((0.0, 1.6450995936628e300, 0.001, 5e-324), 0.9425, "#NUM!"),
    ((0.0, 1.63958774131088e289, 0.0009061, 1e-310), 0.920902973771204, "finite"),
    ((0.0, 1.6396843059997e289, 0.000942, 1e-310), 0.928467257711707, "#NUM!"),
]
OUTSIDE_EDGE_CONFIGS = [(0.000942, 0.928467257711707, 1e-310), (0.001, 0.9425, 5e-324), (7.5e-20, 2e-16, 1e-300), (0.002, 0.95, 1e-200)]


def main():
    mp.mp.prec = PRECISION_BITS
    cases = [answer_case(prior, level) for prior, level in ISSUE_CASES + ROUNDED_AWAY_CASES]
    cases += [case for df in SWITCH_DFS for case in straddle_cases(df)]
    cases += sampled_cases()
    cases += [edge_pin(*pin) for pin in EDGE_PINS]
    cases += [case for config in OUTSIDE_EDGE_CONFIGS for case in outside_edge_cases(*config)]
    OUT.write_text(json.dumps({"mpmath": "1.3.0", "cases": cases}, indent=2) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
