# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for BAYES.NORMAL where its t critical value is near, at or past the cap its quantile search stops at.

Writes tests/engine/fixtures/bayes-normal-far-critical-reference.json, which tests/engine/test_normalPosteriorFarReach.ts
compares the engine against. Each half-width is the t critical value with P(|T| > t) = 1 − level, the regularized
incomplete beta inverted on ln t at 400 bits from the exact level (never from a rounded (1 − level)/2), times
√(βn/(αn·κn)) from the posterior's doubles. Each case records where that exact t lies: its
signed distance ln(t/cap) and its side, "past" the cap or "below" it; the suite decides from that, not from the engine's own
log, which answer it expects. Where the engine's pair-worked distance is within DISTANCE_AMBIGUITY of the cap, on
either side, it does not trust the sign and answers by the log route, as past the cap; no case is put within twice that of
the cap, so that every case's expected answer follows from its side.
The cases:
- the issues' formulas (#304's, #306's and its reviews'), in pairs on each side of the cap, and a level whose 1 − level
  rounds to 1;
- pairs straddling the cap just outside the margin, at degrees of freedom where the search below it was sampled
  accurate; those are also checked against mpmath;
- a seeded sample near and away from the cap across degrees of freedom, levels and shapes;
- the overflow edge of the log route: inputs inside the edge band, pinned at the answers the engine gives, and inputs
  just outside it on both sides, which must answer by the side they are on. The band is a first-order bound on the
  rounding of the logs the engine adds, term by term (edge_tolerance_units).
Also writes bayes-normal-far-distance-reference.json: levels and degrees of freedom at the reachable extremes of the
engine's pair-worked distance, which no 15-digit formula can write, for its functions to be given directly.
Regenerate with:  uv run tests/tools/generate_bayes_far_critical_reference.py
"""

import json
import math
import random
from pathlib import Path

import mpmath as mp

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "bayes-normal-far-critical-reference.json"
DIRECT_OUT = OUT.with_name("bayes-normal-far-distance-reference.json")
PRECISION_BITS = 400
mp.mp.prec = PRECISION_BITS
LARGEST = mp.mpf(2) ** 1024 - mp.mpf(2) ** 971
LARGEST_UNIT = mp.mpf(2) ** 971
THRESHOLD = LARGEST + LARGEST_UNIT / 2
SEARCH_CAP = mp.mpf(2) ** 1023
# Twice the engine's DISTANCE_AMBIGUITY, within which it takes the log route: no case is put this near the cap, either side.
AMBIGUOUS = 2e-22
# Half a unit in the last place, relative, and the room left for the far quantile's ln Γ rise, held as a double.
HALF_UNIT = 2.0**-53
SHAPE_TERMS_ROOM = 32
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


def cap_distance(prior, level):
    return log_critical(level, 2 * mp.mpf(prior[2])) - mp.log(SEARCH_CAP)


def place(distance):
    assert abs(distance) > AMBIGUOUS, distance
    return "past" if distance > 0 else "below"


def log_reach(prior, level):
    _, kappa, alpha, beta = (mp.mpf(v) for v in prior)
    return log_critical(level, 2 * alpha) + (mp.log(beta) - mp.log(alpha) - mp.log(kappa)) / 2


def blank_formula(prior, level):
    return "=BAYES.NORMAL(A1:A2, %s, %s)" % (", ".join(repr(float(v)) for v in prior), repr(level)), [[""], [""]]


def placed_case(prior, level):
    """The formula and its inputs, and where the exact level's t lies: its signed distance ln(t/cap) and its side."""
    assert all(sheet_number(v) == v for v in (*prior, level)), (prior, level)
    distance = cap_distance(prior, level)
    formula, rows = blank_formula(prior, level)
    return {"formula": formula, "data": rows, "prior": list(prior), "level": level, "distance": float(distance), "place": place(distance)}


def answer_case(prior, level, accurate=False, expected_reach=None):
    """A blank-data case: the prior is the posterior, its interval ±the half-width."""
    reach = mp.exp(log_reach(prior, level)) if expected_reach is None else expected_reach
    assert reach <= LARGEST, reach
    return {**placed_case(prior, level), "accurate": accurate, "expected": [*map(float, prior), -float(reach), float(reach)]}


def error_case(prior, level, error="#NUM!"):
    return {**placed_case(prior, level), "error": error}


def asymptote_distance(alpha, level):
    """ln(t/cap) from the far-tail asymptote, whose next term is smaller by ν/t²: cheap enough to hunt levels with."""
    df = 2 * mp.mpf(alpha)
    log_constant = mp.log(2) + (df - 2) / 2 * mp.log(df) - mp.log(mp.beta(df / 2, mp.mpf(1) / 2))
    return (log_constant - mp.log1p(-mp.mpf(level))) / df - mp.log(SEARCH_CAP)


def hunted_cases():
    """Seeded degrees of freedom, each with the 15-digit levels nearest the one putting t at the cap, kept where t is
    within HUNT_REACH of the cap: the side is hardest to tell there. HUNT_COUNT on each side."""
    rng, found = random.Random(HUNT_SEED), {"past": [], "below": []}
    while min(map(len, found.values())) < HUNT_COUNT:
        alpha = sheet_number(10 ** rng.uniform(math.log10(HUNT_SMALLEST_ALPHA), math.log10(SAMPLE_LARGEST_ALPHA)))
        df = 2 * mp.mpf(alpha)
        switch = 1 - mp.exp(mp.log(2) + (df - 2) / 2 * mp.log(df) - mp.log(mp.beta(df / 2, mp.mpf(1) / 2)) - df * mp.log(SEARCH_CAP))
        step = mp.mpf(10) ** (mp.floor(mp.log10(switch)) - 14)
        for level in {sheet_number(float(mp.floor(switch / step) * step + j * step)) for j in (0, 1)}:
            distance = asymptote_distance(alpha, level)
            side = found["past" if distance > 0 else "below"]
            if AMBIGUOUS < abs(distance) < HUNT_REACH and len(side) < HUNT_COUNT:
                side.append(answer_case((0.0, 1.0, alpha, alpha), level))
    return found["past"] + found["below"]


def direct_pin(df, level, beta=None, in_band=False):
    """A level and ν the formula parser cannot write, given to the engine's functions directly: mpmath's ln(t/cap) and
    the half-width at κ = 1 and β (α unless given), from the asymptote at DIRECT_PRECISION_BITS, enough for a
    subnormal ν; #NUM! where that half-width is past the overflow threshold. An in-band pin is well inside the band."""
    with mp.workprec(DIRECT_PRECISION_BITS):
        alpha = df / 2
        beta = alpha if beta is None else beta
        distance = asymptote_distance(alpha, level)
        assert abs(distance) < AMBIGUOUS / 2 if in_band else abs(distance) > AMBIGUOUS, distance
        reach = mp.exp(distance + mp.log(SEARCH_CAP)) * mp.sqrt(mp.mpf(beta) / mp.mpf(alpha))
        pin = {"alpha": alpha, "beta": beta, "level": level, "distance": float(distance)}
        return {**pin, "error": "#NUM!"} if reach >= THRESHOLD else {**pin, "reach": float(reach)}


def direct_pins():
    """The reachable extremes of the pair-worked distance: the largest level below 1 at the largest ν whose t is near
    the cap, a double of ν either side; and a subnormal ν, the doubles of the level either side of its crossing."""
    top = [direct_pin(df, TOP_LEVEL) for df in (TOP_DF, math.nextafter(TOP_DF, 1))]
    with mp.workprec(DIRECT_PRECISION_BITS):
        df = mp.mpf(SUBNORMAL_DF)
        log_constant = mp.log(2) + (df - 2) / 2 * mp.log(df) - mp.log(mp.beta(df / 2, mp.mpf(1) / 2))
        switch = float(-mp.expm1(log_constant - df * mp.log(SEARCH_CAP)))
    bottom = [direct_pin(SUBNORMAL_DF, level) for level in (math.nextafter(switch, 0), math.nextafter(switch, 1))]
    pins = top + bottom
    assert sorted(pin["distance"] > 0 for pin in pins) == [False, False, True, True], pins
    return pins + band_pins()


def band_pins():
    """Reachable t within the band of the cap, past it and below it, each at the half-width β = α keeps finite and at
    β = 1 past the largest double; and the level a double below the past one, outside the band on the below side."""
    past = in_band_pair(BAND_ALPHA, BAND_LEVEL)
    below = in_band_pair(BAND_BELOW_ALPHA, BAND_BELOW_LEVEL)
    control = direct_pin(2 * BAND_ALPHA, math.nextafter(BAND_LEVEL, 0))
    assert past[0]["distance"] > 0 > below[0]["distance"] and control["distance"] < 0, past + below + [control]
    return past + below + [control]


def in_band_pair(alpha, level):
    pins = [direct_pin(2 * alpha, level, beta, in_band=True) for beta in (alpha, 1.0)]
    assert "reach" in pins[0] and "error" in pins[1], pins
    return pins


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
    if abs(log_t - mp.log(SEARCH_CAP)) <= AMBIGUOUS:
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
    """A first-order bound, in units of the threshold's last place, on how far the engine's ln(half-width) may round
    from the exact one: log1p and each ln to a unit, the quotient and every sum to half a unit, each of its own
    magnitude; the ln Γ rise as measured against mpmath; the exponential to a unit."""
    _, kappa, alpha, beta = prior
    df = 2 * alpha
    divided = math.log1p(-level) / df
    log_t = float(log_critical(level, 2 * mp.mpf(alpha)))
    logs = [math.log(v) for v in (beta, alpha, kappa)]
    log_scale = (logs[0] - logs[1] - logs[2]) / 2
    critical = 3 * abs(divided) + abs(log_t) + 2 * abs(math.log(df)) + SHAPE_TERMS_ROOM
    scale = sum(map(abs, logs)) + (abs(logs[0] - logs[1]) + abs(2 * log_scale)) / 2
    return critical + scale + abs(log_t + log_scale) + 1


def edge_pin(prior, level, answer):
    """An input inside the edge band, pinned at what the engine answers. A finite one carries the exact half-width's
    signed offset from the threshold and the band's bound, both in units of the largest double's last place: the answer
    must lie within the bound of that offset."""
    reach = mp.exp(log_reach(prior, level))
    units, bound = (reach - THRESHOLD) / LARGEST_UNIT, edge_tolerance_units(prior, level)
    assert abs(units) <= bound, (prior, level, units)
    assert cap_distance(prior, level) > 0
    if answer != "finite":
        assert units < 0, units
        return error_case(prior, level, answer)
    case = answer_case(prior, level, expected_reach=min(reach, LARGEST))
    return {**case, "edgeOffset": float(units), "edgeBound": bound}


def outside_edge_cases(alpha, level, beta):
    """κ putting the half-width just outside the edge band on each side: finite below it, #NUM! past it."""
    log_t = log_critical(level, 2 * mp.mpf(alpha))
    kappa_at = lambda units: sheet_number(float(mp.mpf(beta) / mp.mpf(alpha) * (mp.exp(log_t) / (THRESHOLD + units * LARGEST_UNIT)) ** 2))
    band = edge_tolerance_units((0.0, kappa_at(0), alpha, beta), level) + EDGE_OUTSIDE_UNITS
    below, past = ((0.0, kappa_at(side * band), alpha, beta) for side in (-1, 1))
    for prior, side in ((below, -1), (past, 1)):
        units = (mp.exp(log_reach(prior, level)) - THRESHOLD) / LARGEST_UNIT
        assert side * units > edge_tolerance_units(prior, level), (prior, level, units)
    return [answer_case(below, level), error_case(past, level)]


ISSUE_CASES = [
    ((0.0, 1e100, 0.002, 1e-300), 0.95),
    ((0.0, 1.0, 0.002, 2e-103), 0.95),
    ((0.0, 1.0, 6e-17, 6e-217), 1e-13),
    ((0.0, 1.0, 7.5875e-20, 7.5875e-120), 1.2e-16),
    ((0.0, 1.0, 8e-20, 8e-120), 1.2e-16),
    # Pairs a 15-digit level step apart, one on each side of the cap: where 1 − level rounds to 1 (below the cap the
    # search answered 0 before #318), and where it does not (below the cap it answered from its rounded tail then).
    ((0.0, 1.0, 6e-21, 6e-121), 8.79260883653913e-18),
    ((0.0, 1.0, 6e-21, 6e-121), 8.79260883653912e-18),
    ((0.0, 1.0, 1.63e-19, 1.63e-119), 2.38327648903399e-16),
    ((0.0, 1.0, 1.63e-19, 1.63e-119), 2.383276489034e-16),
]
# Past the cap by more than a 15-digit step, with a half-width past the largest double where the search's is not.
# The third review's: t below the cap where 1 − level rounds to 1 (the search answered 0 before #318, at two β; at β = 6.37e-20 the
# exact half-width is past the largest double, so it has no reference here), and just past it where the search answered
# from its rounded tail then, at β = α and near the largest double.
REVIEW_CASES = [
    ((0.0, 1.0, 6.37e-22, 6.37e-120), 9.34910600103248e-19),
    ((0.0, 1.0, 6.37e-22, 6.37e-22), 9.34910600103248e-19),
    ((0.0, 1.0, 0.00026138, 0.00026138), 0.311349220278494),
]
ISSUE_ERROR_CASES = [((0.0, 1.0, 1.63e-19, 1.63e-17), 2.383276489034e-16)]
# Nearer the cap than a double-held ln Γ rise could resolve, on each side.
BAND_EDGE_CASES = [
    ((0.0, 1.0, 5.75439937337159e-20, 5.75439937337159e-120), 8.41968763962672e-17),
    ((0.0, 1.0, 4.83058802039774e-19, 4.83058802039774e-119), 7.05771336832984e-16),
]
# Where the pair-worked distance's error is largest: just short of the level series' reach, and just past it, where
# the pair-held log divides by the smallest degrees of freedom.
SERIES_EDGE_CASES = [
    ((0.0, 1.0, 6.71180930306702e-07, 6.71180930306702e-07), 0.000961397893993318),
    ((0.0, 1.0, 9.62701780435717e-07, 9.62701780435717e-07), 0.00137833689767473),
]
# A level so small that 1 − level rounds to 1, where the search's tail was ½ and its critical value 0 before #318.
ROUNDED_AWAY_CASES = [((0.0, 1.0, 1.83e-20, 1.83e-200), 3e-17)]
# Degrees of freedom at which the search's answers just below the cap were sampled within the suite's tolerance; at
# smaller ones the search's rounded tail (1 − level)/2, its target before #318, moved the critical value by more.
SWITCH_DFS = [0.02, 0.004, 0.001, 1e-4]
SWITCH_SLACK = 1e-9
SWITCH_SCALE_SQUARED = 1e-200
# The largest level below 1, and the ν at which its t is just past the cap: the shape series' largest reachable b.
TOP_LEVEL = 1 - 2.0**-53
TOP_DF = 0.05165148354903855
SUBNORMAL_DF = 2e-310
BAND_ALPHA = (1 + 1982133838 / 2**52) / 2**66
BAND_LEVEL = (6441469681 * 1000000 + 306069) / 2**108
BAND_BELOW_ALPHA = (1 + 2889053498 / 2**52) / 2**60
BAND_BELOW_LEVEL = (6423180004 * 1000000 + 612719) / 2**102
DIRECT_PRECISION_BITS = 1300
HUNT_SEED = 317
HUNT_COUNT = 8
HUNT_REACH = 1e-14
HUNT_SMALLEST_ALPHA = 1e-22
SAMPLE_SEED = 306
SAMPLE_COUNT = 120
SAMPLE_NEAR_SHARE = 0.7
SAMPLE_LARGEST_ALPHA = 0.026
EDGE_OUTSIDE_UNITS = 100
EDGE_PINS = [
    ((0.0, 2.03309322517746e241, 7.5e-20, 1e-300), 2e-16, "finite"),
    ((0.0, 1.6450995936628e300, 0.001, 5e-324), 0.9425, "#NUM!"),
    ((0.0, 1.63958774131088e289, 0.0009061, 1e-310), 0.920902973771204, "finite"),
    ((0.0, 1.6396843059997e289, 0.000942, 1e-310), 0.928467257711707, "#NUM!"),
    # β = α, κ near the last finite exponential: its review's case, past the threshold.
    ((0.0, 12.415248270942, 0.0007291, 0.0007291), 0.647467689522027, "finite"),
    # t just past the cap, where the search answers below it: the log route's answer near the largest double.
    ((0.0, 1.0, 0.00026138, 0.00104552), 0.311349220278494, "finite"),
]
OUTSIDE_EDGE_CONFIGS = [
    (0.000942, 0.928467257711707, 1e-310),
    (0.001, 0.9425, 5e-324),
    (7.5e-20, 2e-16, 1e-300),
    (0.002, 0.95, 1e-200),
    (0.0007291, 0.647467689522027, 0.0007291),
]


def main():
    cases = [answer_case(prior, level) for prior, level in ISSUE_CASES + BAND_EDGE_CASES + REVIEW_CASES + SERIES_EDGE_CASES + ROUNDED_AWAY_CASES]
    cases += hunted_cases()
    cases += [error_case(prior, level) for prior, level in ISSUE_ERROR_CASES]
    cases += [case for df in SWITCH_DFS for case in straddle_cases(df)]
    cases += sampled_cases()
    cases += [edge_pin(*pin) for pin in EDGE_PINS]
    cases += [case for config in OUTSIDE_EDGE_CONFIGS for case in outside_edge_cases(*config)]
    OUT.write_text(json.dumps({"mpmath": "1.3.0", "cases": cases}, indent=2) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")
    pins = direct_pins()
    DIRECT_OUT.write_text(json.dumps({"mpmath": "1.3.0", "cases": pins}, indent=2) + "\n")
    print(f"wrote {len(pins)} cases to {DIRECT_OUT}")


if __name__ == "__main__":
    main()
