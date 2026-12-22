# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for BAYES.ABTEST's lift interval and expected loss at large counts, in closed form.

Writes tests/engine/fixtures/bayes-large-count-digits-reference.json, which tests/engine/test_bayes.ts compares against.
Each arm's shape is the double the engine forms, prior + successes, then, at 60 digits:
- equal all-success arms Beta(a, 1): -ln p is exponential with rate a, so ln(pB / pA) is Laplace with scale 1/a. The
  lift interval at level L is expm1(-+ ln(1 / (1 - L)) / a) and the expected loss a / ((a + 1)(2a + 1));
- a flat A beside an all-success B, Beta(b, 1): the expected loss is the integral of y^b (1 - y) dy, 1 / ((b + 1)(b + 2));
- all-success arms under a prior beta below 1: past these counts 1 - p is Gamma(beta) / a to a relative O(1 / a), so
  ln(pB / pA) is G_A / a_A - G_B / a_B, its quantiles found by bisection on its distribution function.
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
# (count A, count B, prior beta): the quantiles lie far inside the log ratio's spread, beside a beta below 1.
SMALL_BETA_ARMS = [("1E15", "1E12", "0.05")]
# Enough halvings of the search range, and digits, for a double's worth of each quantile; more only costs time.
QUANTILE_BISECTIONS = 80
SMALL_BETA_DIGITS = 30
QUANTILE_REACH = 100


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


def flat_a_case(count):
    b = shape(count)
    return {"formula": '=BAYES.ABTEST(0,0,%s,%s,1,1,"expected_loss")' % (count, count), "expected": [float(1 / ((b + 1) * (b + 2)))]}


def gamma_below(beta, x):
    return mp.gammainc(beta, 0, x, regularized=True) if x > 0 else mp.mpf(0)


def outer_expectation(beta, start, inner):
    # E over G ~ Gamma(beta) from `start` > 0, where its density is smooth, of `inner`, with breaks just past the start.
    density = lambda g: g ** (beta - 1) * mp.exp(-g) / mp.gamma(beta)
    near = [start * (1 + mp.mpf(10) ** k) for k in range(-12, 1, 3)]
    return mp.quad(lambda g: density(g) * inner(g), [start] + near + [mp.inf])


def log_ratio_below(q, a_a, a_b, beta):
    # P(G_A / a_A - G_B / a_B <= q), as an expectation over the arm whose threshold is above 0, so the shape below 1
    # keeps its singular density inside the incomplete gamma.
    if q < 0:
        return outer_expectation(beta, -q * a_b, lambda g: gamma_below(beta, a_a * (q + g / a_b)))
    return 1 - outer_expectation(beta, q * a_a, lambda g: gamma_below(beta, a_b * (g / a_a - q)))


def log_ratio_quantile(p, a_a, a_b, beta):
    low, high = -QUANTILE_REACH / a_b, QUANTILE_REACH / a_a
    for _ in range(QUANTILE_BISECTIONS):
        middle = (low + high) / 2
        low, high = (middle, high) if log_ratio_below(middle, a_a, a_b, beta) < p else (low, middle)
    return (low + high) / 2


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
    cases += [small_beta_case(*arms) for arms in SMALL_BETA_ARMS]
    OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")


if __name__ == "__main__":
    main()
