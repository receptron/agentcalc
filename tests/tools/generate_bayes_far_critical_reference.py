# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for BAYES.NORMAL where its t critical value is at or past the cap its quantile search stops at.

Writes tests/engine/fixtures/bayes-normal-far-critical-reference.json, which tests/engine/test_normalPosteriorFarReach.ts
compares the engine against. Each half-width is the t critical value with P(|T| > t) = 1 − level, the regularized
incomplete beta inverted on ln t at 400 bits from the exact level (never from a rounded (1 − level)/2), times
√(βn/(αn·κn)) from the posterior's doubles:
- the issues' formulas (#304's and #306's), and a level whose 1 − level rounds to 1;
- pairs straddling the switch at the cap, at degrees of freedom where the search below it is accurate, each side
  asserted here to lie on its side of the cap;
- the overflow edge of the log route: one input whose half-width is just past the threshold but answers finite, and
  one just below it that answers #NUM!, both within the edge tolerance, pinned at the answers the engine gives.
Regenerate with:  uv run tests/tools/generate_bayes_far_critical_reference.py
"""

import json
from pathlib import Path

import mpmath as mp

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "bayes-normal-far-critical-reference.json"
PRECISION_BITS = 400
LARGEST = mp.mpf(2) ** 1024 - mp.mpf(2) ** 971
LARGEST_UNIT = mp.mpf(2) ** 971
SEARCH_CAP = mp.mpf(2) ** 1023


def log_two_tail(u, df):
    """ln P(|T| > e^u) at df degrees of freedom."""
    return mp.log(mp.betainc(df / 2, mp.mpf(1) / 2, 0, df / (df + mp.exp(2 * u)), regularized=True))


def critical(level, df):
    """The t with P(|T| > t) = 1 − level, solved on ln t."""
    df, target = mp.mpf(df), mp.log1p(-mp.mpf(level))
    start = max(-target / df + mp.log(df) / 2, mp.mpf(1))
    return mp.exp(mp.findroot(lambda u: log_two_tail(u, df) - target, start))


def scale(alpha, kappa, beta):
    return mp.sqrt(mp.mpf(beta) / (mp.mpf(alpha) * mp.mpf(kappa)))


def half_width(prior, level):
    _, kappa, alpha, beta = prior
    return critical(level, 2 * mp.mpf(alpha)) * scale(alpha, kappa, beta)


def sheet_number(value):
    """`value` as the formula parser reads it back: to 15 significant digits."""
    return float("%.15g" % value)


def blank_formula(prior, level):
    return "=BAYES.NORMAL(A1:A2, %s, %s)" % (", ".join(repr(float(v)) for v in prior), repr(level)), [[""], [""]]


def ends_case(prior, level, route):
    """A blank-data case: the prior is the posterior, its interval ±the half-width."""
    reach = half_width(prior, level)
    assert reach < LARGEST, reach
    past_cap = critical(level, 2 * mp.mpf(prior[2])) >= SEARCH_CAP
    assert past_cap == (route == "log"), (prior, level, route)
    assert all(sheet_number(v) == v for v in (*prior, level)), (prior, level)
    formula, rows = blank_formula(prior, level)
    return {"formula": formula, "data": rows, "route": route, "expected": [*map(float, prior), -float(reach), float(reach)]}


def switch_level(df):
    """The level at which the critical value is the search's cap."""
    return 1 - mp.exp(log_two_tail(mp.log(SEARCH_CAP), mp.mpf(df)))


def straddle_cases(df):
    alpha = df / 2
    prior = (0.0, 1.0, alpha, alpha * SWITCH_SCALE_SQUARED)
    switch = switch_level(df)
    below, above = (sheet_number(float(switch * (1 + side * SWITCH_SLACK))) for side in (-1, 1))
    return [ends_case(prior, below, "search"), ends_case(prior, above, "log")]


def edge_case(prior, level, answer):
    """An input within the edge tolerance of the overflow threshold, on the side its answer does not follow, pinned at
    what the engine answers: a finite end where the half-width is past the threshold, #NUM! where it is below."""
    reach = half_width(prior, level)
    threshold = LARGEST + LARGEST_UNIT / 2
    assert abs(reach - threshold) <= EDGE_TOLERANCE_UNITS * LARGEST_UNIT, reach
    assert critical(level, 2 * mp.mpf(prior[2])) >= SEARCH_CAP
    formula, rows = blank_formula(prior, level)
    if answer != "finite":
        assert reach < threshold, reach
        return {"formula": formula, "data": rows, "error": answer}
    assert reach > threshold, reach
    return {"formula": formula, "data": rows, "route": "log", "expected": [*map(float, prior), -float(LARGEST), float(LARGEST)]}


ISSUE_CASES = [
    ((0.0, 1e100, 0.002, 1e-300), 0.95),
    ((0.0, 1.0, 0.002, 2e-103), 0.95),
    ((0.0, 1.0, 6e-17, 6e-217), 1e-13),
    ((0.0, 1.0, 7.5875e-20, 7.5875e-120), 1.2e-16),
]
# A level so small that 1 − level rounds to 1, where the search's tail is ½ and its critical value 0.
ROUNDED_AWAY_CASES = [((0.0, 1.0, 1.83e-20, 1.83e-200), 3e-17)]
# Degrees of freedom whose search below the switch is accurate to the suite's tolerance; below them the search's
# rounded tail (1 − level)/2 moves the critical value by more.
SWITCH_DFS = [0.02, 0.004, 0.001, 1e-4]
SWITCH_SLACK = 1e-12
SWITCH_SCALE_SQUARED = 1e-200
# Within this many units in the last place of the largest double of the overflow threshold the log route's
# finite-or-#NUM! decision may go either way, its logs' rounding growing with their size; one input past the threshold
# and one below it pin the answers the engine gives.
EDGE_TOLERANCE_UNITS = 2000
EDGE_PINS = [
    ((0.0, 2.03309322517746e241, 7.5e-20, 1e-300), 2e-16, "finite"),
    ((0.0, 1.6450995936628e300, 0.001, 5e-324), 0.9425, "#NUM!"),
]


def main():
    mp.mp.prec = PRECISION_BITS
    cases = [ends_case(prior, level, "log") for prior, level in ISSUE_CASES + ROUNDED_AWAY_CASES]
    cases += [case for df in SWITCH_DFS for case in straddle_cases(df)]
    cases += [edge_case(*pin) for pin in EDGE_PINS]
    OUT.write_text(json.dumps({"mpmath": "1.3.0", "cases": cases}, indent=2) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
