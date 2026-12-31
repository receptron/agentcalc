# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for BAYES.ABTEST where an arm is narrower than the doubles about its mean can place freely.

Writes tests/engine/fixtures/bayes-placement-reference.json, which tests/engine/test_bayes.ts compares against. Each
count is taken as the double the engine reads (`3.6E19-25500000000` is that subtraction in doubles), then:
- placed: P(B > A) for flat-prior arms of equal trial totals, by the normal approximation to the beta difference,
  whose error at these shapes is O(z^4/n), far below the placement error the test allows;
- narrowB: E[B^a] for A ~ Beta(a, 1) and B ~ Beta(b, f), which is P(B > A), from log-gamma;
- liftLower: the lower end of the 95% interval of pB/pA - 1 for arms (1, 2) and (3, 3) with prior (1, 1/16), the root
  of the lift's distribution function, itself a quadrature;
- deepTail: P(B > A) for two narrow flat-prior arms far apart, deep in both tails: the double integral of
  f_A(x)·f_B(y) over y > x from ln Γ, over x in steps of the product's spread about where f_A·f_B peaks, and over
  y − x in multiples of B's density's decay length there, σB²/(peak − E[pB]);
- narrowPair: the same double integral for two narrow arms a few spreads apart beside large priors, whose shapes are
  the engine's sums in doubles.
Regenerate with:  uv run tests/tools/generate_bayes_placement_reference.py
"""

import json
import re
from pathlib import Path

import mpmath as mp

mp.mp.dps = 60
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "bayes-placement-reference.json"

# Each B count is written as A's less an exact difference: a literal past 15 significant digits is cut to 15 as Excel
# reads it, so it would not be the double these references take.
PLACED_ARMS = [
    ("30000000000000000,60000000000000000,30000000000000000-1385640648,60000000000000000", (3e16, 6e16, 3e16 - 1385640648, 6e16)),
    ("60000000000000000,1.2E17,60000000000000000-7348469232,1.2E17", (6e16, 1.2e17, 6e16 - 7348469232, 1.2e17)),
    ("1.4E17,2.8E17,1.4E17-1593946048,2.8E17", (1.4e17, 2.8e17, 1.4e17 - 1593946048, 2.8e17)),
    ("3E17,6E17,3E17-16431676736,6E17", (3e17, 6e17, 3e17 - 16431676736, 6e17)),
    ("1.2E18,2.4E18,1.2E18-8763560960,2.4E18", (1.2e18, 2.4e18, 1.2e18 - 8763560960, 2.4e18)),
    ("2.3E18,4.6E18,2.3E18-45497252608,4.6E18", (2.3e18, 4.6e18, 2.3e18 - 45497252608, 4.6e18)),
    ("3.6E19,7.2E19,3.6E19-25500000000,7.2E19", (3.6e19, 7.2e19, 3.6e19 - 25500000000, 7.2e19)),
]


DEEP_TAIL_ARMS = [
    ("1E14,2E14,99999630000000,2E14", (10**14, 2 * 10**14, 99999630000000, 2 * 10**14)),
    ("1E13,2E13,9999905200000,2E13", (10**13, 2 * 10**13, 9999905200000, 2 * 10**13)),
    ("3E14,1E15,299999320000000,1E15", (3 * 10**14, 10**15, 299999320000000, 10**15)),
    # Spreads near 1E-96, whose variances' product underflows a double.
    ("1E8,1E100,99485700,1E100", (10**8, 1e100, 99485700, 1e100)),
]
# Narrow arms near 1/4 a few of their spreads apart beside large priors: B's distribution is no gamma tail there.
NARROW_PAIR_ARMS = [
    ("1581138830,1581138830,0,1581138830,1E17,3E17", (1581138830.0, 1581138830.0, 0.0, 1581138830.0, 1e17, 3e17)),
    ("32000000000,32000000000,0,32000000000,1E18,3E18", (32e9, 32e9, 0.0, 32e9, 1e18, 3e18)),
]
DEEP_X_STEPS = range(-80, 81)
HUGE_COUNT = 1e50
HUGE_COUNT_DPS = 140
DEEP_DECAY_MULTIPLES = [0, 0.125, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 64, 128, 256]


def flat_shapes(successes: float, trials: float) -> tuple[mp.mpf, mp.mpf]:
    return mp.mpf(successes) + 1, mp.mpf(trials) - mp.mpf(successes) + 1


def engine_shapes(successes: float, trials: float, prior: tuple[float, float]) -> tuple[mp.mpf, mp.mpf]:
    # Beside a large prior the engine's sums round at the shapes' spacing, which moves P at the arms' separation.
    return mp.mpf(prior[0] + successes), mp.mpf(prior[1] + (trials - successes))


def placed_probability(c1: float, n1: float, c2: float, n2: float) -> mp.mpf:
    (a1, b1), (a2, b2) = flat_shapes(c1, n1), flat_shapes(c2, n2)
    mean = lambda a, b: a / (a + b)
    variance = lambda a, b: a * b / ((a + b) ** 2 * (a + b + 1))
    return mp.ncdf((mean(a2, b2) - mean(a1, b1)) / mp.sqrt(variance(a1, b1) + variance(a2, b2)))


def narrow_b() -> mp.mpf:
    a = mp.mpf(149533581377536.0) + 1
    b, f = flat_shapes(1e26, 1e26 + 67e10)
    return mp.exp(mp.loggamma(b + a) + mp.loggamma(b + f) - mp.loggamma(b) - mp.loggamma(b + f + a))


def lift_lower() -> mp.mpf:
    a_shape = (mp.mpf(1) + 1, mp.mpf(1) + mp.mpf(1) / 16)
    b_shape = (mp.mpf(3) + 1, mp.mpf(1) / 16)
    lift_cdf = lambda lift: mp.quad(
        lambda x: beta_density(x, a_shape) * mp.betainc(*b_shape, 0, min(x * (1 + lift), 1), regularized=True),
        [0, 1 / (1 + lift), 1],
    )
    return mp.findroot(lambda lift: lift_cdf(lift) - mp.mpf("0.025"), mp.mpf("0.0001"))


def log_beta(shape: tuple[mp.mpf, mp.mpf]) -> mp.mpf:
    a, b = shape
    return mp.loggamma(a) + mp.loggamma(b) - mp.loggamma(a + b)


def log_density(x: mp.mpf, shape: tuple[mp.mpf, mp.mpf], shape_log_beta: mp.mpf) -> mp.mpf:
    a, b = shape
    return (a - 1) * mp.log(x) + (b - 1) * mp.log1p(-x) - shape_log_beta


def deep_tail(c1: int, n1: int, c2: int, n2: int, *prior: float) -> mp.mpf:
    shapes_of = (lambda c, n: engine_shapes(c, n, prior)) if prior else flat_shapes
    arm_a, arm_b = shapes_of(c1, n1), shapes_of(c2, n2)
    mean = lambda shape: shape[0] / (shape[0] + shape[1])
    variance = lambda shape: shape[0] * shape[1] / ((shape[0] + shape[1]) ** 2 * (shape[0] + shape[1] + 1))
    va, vb = variance(arm_a), variance(arm_b)
    peak = (mean(arm_a) * vb + mean(arm_b) * va) / (va + vb)
    spread = mp.sqrt(va * vb / (va + vb))
    gaps = [k * vb / (peak - mean(arm_b)) for k in DEEP_DECAY_MULTIPLES]
    # ln B per arm once, not per point: at 1E100 trials each loggamma is slow.
    beta_a, beta_b = log_beta(arm_a), log_beta(arm_b)
    inner = lambda x: mp.quad(lambda gap: mp.exp(log_density(x, arm_a, beta_a) + log_density(x + gap, arm_b, beta_b)), gaps)
    return mp.quad(inner, [peak + k * spread for k in DEEP_X_STEPS])


def beta_density(x: mp.mpf, shape: tuple[mp.mpf, mp.mpf]) -> mp.mpf:
    a, b = shape
    return x ** (a - 1) * (1 - x) ** (b - 1) / mp.beta(a, b)


cases = [{"kind": "placed", "arms": arms, "expected": float(placed_probability(*counts))} for arms, counts in PLACED_ARMS]
cases.append({"kind": "narrowB", "arms": "149533581377536,149533581377536,1E26,1E26+67E10", "expected": float(narrow_b())})
def deep_tail_reference(counts: tuple[float, ...]) -> float:
    # At 1E100 trials ln B is a difference of log-gammas near 2E102, itself near −2E10: 60 digits leave none.
    with mp.workdps(HUGE_COUNT_DPS if max(counts) > HUGE_COUNT else mp.mp.dps):
        return float(deep_tail(*counts))


cases.extend({"kind": "deepTail", "arms": arms, "expected": deep_tail_reference(counts)} for arms, counts in DEEP_TAIL_ARMS)
cases.extend({"kind": "narrowPair", "arms": arms, "expected": deep_tail_reference(counts)} for arms, counts in NARROW_PAIR_ARMS)
cases.append({"kind": "liftLower", "arms": '1,2,3,3,1,0.0625,"lift_interval"', "expected": float(lift_lower())})
# Prettier writes an exponent without its leading zero (1e-5, not 1e-05), and checks the fixture so.
text = re.sub(r"e([-+])0(\d)", r"e\1\2", json.dumps({"cases": cases}, indent=2)) + "\n"
OUT.write_text(text)
print(text)
