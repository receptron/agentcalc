# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for BAYES.ABTEST's lift interval and expected loss at large counts, in closed form where the arms
have one and by the gamma limit's numerical quantiles where they do not.

Writes tests/engine/fixtures/bayes-large-count-digits-reference.json, which tests/engine/test_bayes.ts compares against.
Each arm's shape is the double the engine forms, prior + successes, then, at 60 digits (the gamma limit's at
SMALL_BETA_DIGITS):
- equal all-success arms Beta(a, 1): -ln p is exponential with rate a, so ln(pB / pA) is Laplace with scale 1/a. The
  lift interval at level L is expm1(-+ ln(1 / (1 - L)) / a) and the expected loss a / ((a + 1)(2a + 1));
- unequal all-success arms Beta(a, 1), Beta(b, 1): ln(pB / pA) is an asymmetric Laplace, P(<= u) = a / (a + b) e^(b u)
  below 0 and 1 - b / (a + b) e^(-a u) above it, inverted for each end;
- a flat A beside an all-success B, Beta(b, 1): the expected loss is the integral of y^b (1 - y) dy, 1 / ((b + 1)(b + 2));
- all-success arms under a prior beta below 1: past these counts 1 - p is Gamma(beta) / a to a relative O(1 / a), so
  ln(pB / pA) is G_A / a_A - G_B / a_B, its quantiles found by bisection on their log magnitude (a beta far below 1
  holds them far inside the spread).
Regenerate with:  uv run tests/tools/generate_bayes_large_count_digits_reference.py  (then `yarn format` for the committed layout)
"""

import json
from pathlib import Path

import mpmath as mp

mp.mp.dps = 60
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "bayes-large-count-digits-reference.json"
LEVEL = mp.mpf("0.95")
EQUAL_ARM_COUNTS = ["1E6", "1E10", "1E14", "1E17"]
FLAT_A_COUNTS = ["1E10", "1E20", "1E23"]
UNEQUAL_ARM_COUNTS = [("1E25", "1E12"), ("1E18", "1E12")]
# (count A, count B, prior beta): the quantiles lie far inside the log ratio's spread, beside a beta below 1.
SMALL_BETA_ARMS = [("1E15", "1E12", "0.05"), ("1E15", "1E15", "0.0001"), ("1E15", "1E15", "0.00005"), ("1E180", "1E180", "0.0001")]
# Enough halvings of the search range, and digits, for a double's worth of each quantile; more only costs time.
QUANTILE_BISECTIONS = 80
SMALL_BETA_DIGITS = 30
QUANTILE_REACH = 100
# Over s = ln G: pieces this wide, to where e^-G is far below the digits kept.
LOG_STEP = 40
LOG_REACH = mp.log(200)
# The smallest magnitude searched; past the smallest double, so any quantile a double holds is inside.
SMALLEST_MAGNITUDE = mp.mpf("1e-400")


def shape(count):
    return mp.mpf(1 + float(count))


def equal_arm_cases(count):
    a = shape(count)
    reach = mp.log(1 / (1 - LEVEL)) / a
    arms = ",".join([count] * 4)
    return [
        {"formula": '=BAYES.ABTEST(%s,1,1,"lift_interval")' % arms, "expected": [float(mp.expm1(-reach)), float(mp.expm1(reach))]},
        {"formula": '=BAYES.ABTEST(%s,1,1,"expected_loss")' % arms, "expected": [float(a / ((a + 1) * (2 * a + 1)))]},
    ]


def asymmetric_laplace_quantile(p, a, b):
    below_zero = a / (a + b)
    return mp.log(p / below_zero) / b if p <= below_zero else -mp.log((1 - p) / (1 - below_zero)) / a


def unequal_arm_case(count_a, count_b):
    a, b = shape(count_a), shape(count_b)
    tail = (1 - LEVEL) / 2
    arms = ",".join([count_a, count_a, count_b, count_b])
    ends = [float(mp.expm1(asymmetric_laplace_quantile(p, a, b))) for p in (tail, 1 - tail)]
    return {"formula": '=BAYES.ABTEST(%s,1,1,"lift_interval")' % arms, "expected": ends}


def flat_a_case(count):
    b = shape(count)
    return {"formula": '=BAYES.ABTEST(0,0,%s,%s,1,1,"expected_loss")' % (count, count), "expected": [float(1 / ((b + 1) * (b + 2)))]}


def gamma_below(beta, x):
    return mp.gammainc(beta, 0, x, regularized=True) if x > 0 else mp.mpf(0)


def outer_expectation(beta, start, inner):
    # E over G ~ Gamma(beta) from `start` > 0 of `inner`, over s = ln G: a beta far below 1 spreads G's mass evenly over
    # ln G, across as many decades as `start` lies below 1. Breaks just past the start, then every LOG_STEP.
    density = lambda s: mp.exp(beta * s - mp.exp(s)) / mp.gamma(beta)
    first = mp.log(start)
    near = [first + mp.mpf(10) ** k for k in range(-12, 1, 3)]
    far = [first + 1 + LOG_STEP * k for k in range(int((LOG_REACH - first) / LOG_STEP) + 1)]
    return mp.quad(lambda s: density(s) * inner(mp.exp(s)), [first] + near + far + [max(far[-1], LOG_REACH) + LOG_STEP])


def log_ratio_below(q, a_a, a_b, beta):
    # P(G_A / a_A - G_B / a_B <= q), as an expectation over the arm whose threshold is above 0, so the shape below 1
    # keeps its singular density inside the incomplete gamma.
    if q < 0:
        return outer_expectation(beta, -q * a_b, lambda g: gamma_below(beta, a_a * (q + g / a_b)))
    return 1 - outer_expectation(beta, q * a_a, lambda g: gamma_below(beta, a_b * (g / a_a - q)))


def log_ratio_quantile(p, a_a, a_b, beta):
    # The sign from where p falls beside P(below 0), then bisection on ln|q|, along which P moves by `sign`.
    sign = -1 if p < log_ratio_below(-SMALLEST_MAGNITUDE, a_a, a_b, beta) else 1
    low, high = mp.log(SMALLEST_MAGNITUDE), mp.log(QUANTILE_REACH / min(a_a, a_b))
    for _ in range(QUANTILE_BISECTIONS):
        middle = (low + high) / 2
        above = (log_ratio_below(sign * mp.exp(middle), a_a, a_b, beta) < p) == (sign > 0)
        low, high = (middle, high) if above else (low, middle)
    return sign * mp.exp((low + high) / 2)


def small_beta_case(count_a, count_b, beta):
    with mp.workdps(SMALL_BETA_DIGITS):
        return small_beta_lift(count_a, count_b, beta)


def small_beta_lift(count_a, count_b, beta):
    a_a, a_b, b = mp.mpf(1 + float(count_a)), mp.mpf(1 + float(count_b)), mp.mpf(beta)
    tail = (1 - LEVEL) / 2
    ends = [mp.expm1(log_ratio_quantile(p, a_a, a_b, b)) for p in (tail, 1 - tail)]
    arms = ",".join([count_a, count_a, count_b, count_b])
    return {"formula": '=BAYES.ABTEST(%s,1,%s,"lift_interval")' % (arms, beta), "expected": [float(end) for end in ends]}


def main():
    cases = [case for count in EQUAL_ARM_COUNTS for case in equal_arm_cases(count)] + [flat_a_case(count) for count in FLAT_A_COUNTS]
    cases += [unequal_arm_case(*arms) for arms in UNEQUAL_ARM_COUNTS]
    cases += [small_beta_case(*arms) for arms in SMALL_BETA_ARMS]
    OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")


if __name__ == "__main__":
    main()
