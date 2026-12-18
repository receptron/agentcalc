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
- lossBetaOne: the expected loss of B ~ Beta(b, 1) at ordinary counts, E[A^(b+1)]/(b+1), from beta functions;
- lossAlphaOne: the expected loss beside A ~ Beta(1, f) at ordinary counts, E[(1 - B)^(f+1)]/(f+1), from beta functions;
- subnormal: a subnormal P(B > A) at ordinary counts, the quadrature of B's density times A's distribution.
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


def flat_shapes(successes: float, trials: float) -> tuple[mp.mpf, mp.mpf]:
    return mp.mpf(successes) + 1, mp.mpf(trials) - mp.mpf(successes) + 1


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


LOSS_BETA_ONE_ARMS = [(0, 350, 550, 550, 1, 1), (0, 300, 100, 100, 3, 1)]


def loss_beta_one(c1: int, n1: int, c2: int, n2: int, prior_a: int, prior_b: int) -> mp.mpf:
    a, f = mp.mpf(prior_a + c1), mp.mpf(prior_b + n1 - c1)
    b = mp.mpf(prior_a + c2)
    assert prior_b + n2 - c2 == 1
    return mp.beta(a + b + 1, f) / (mp.beta(a, f) * (b + 1))


def loss_alpha_one(c1: int, n1: int, c2: int, n2: int, prior_a: int, prior_b: int) -> mp.mpf:
    assert prior_a + c1 == 1
    f = mp.mpf(prior_b + n1 - c1)
    b, g = mp.mpf(prior_a + c2), mp.mpf(prior_b + n2 - c2)
    return mp.beta(b, g + f + 1) / (mp.beta(b, g) * (f + 1))


def subnormal() -> mp.mpf:
    a_shape = (mp.mpf("583.5"), mp.mpf("0.5"))
    b_shape = (mp.mpf("24.5"), mp.mpf("572.5"))
    pieces = [mp.mpf(k) / 160 for k in range(161)]
    return mp.quad(lambda y: beta_density(y, b_shape) * mp.betainc(*a_shape, 0, y, regularized=True), pieces, maxdegree=10)


def beta_density(x: mp.mpf, shape: tuple[mp.mpf, mp.mpf]) -> mp.mpf:
    a, b = shape
    return x ** (a - 1) * (1 - x) ** (b - 1) / mp.beta(a, b)


cases = [{"kind": "placed", "arms": arms, "expected": float(placed_probability(*counts))} for arms, counts in PLACED_ARMS]
cases.append({"kind": "narrowB", "arms": "149533581377536,149533581377536,1E26,1E26+67E10", "expected": float(narrow_b())})
cases.append({"kind": "liftLower", "arms": '1,2,3,3,1,0.0625,"lift_interval"', "expected": float(lift_lower())})
cases += [{"kind": "lossBetaOne", "arms": ",".join(map(str, arms)) + ',"expected_loss"', "expected": float(loss_beta_one(*arms))} for arms in LOSS_BETA_ONE_ARMS]
LOSS_ALPHA_ONE_ARMS = (0, 951, 480, 592, 1, 1)
cases.append({"kind": "lossAlphaOne", "arms": ",".join(map(str, LOSS_ALPHA_ONE_ARMS)) + ',"expected_loss"', "expected": float(loss_alpha_one(*LOSS_ALPHA_ONE_ARMS))})
cases.append({"kind": "subnormal", "arms": "583,583,24,596,0.5,0.5", "expected": float(subnormal())})
# Prettier writes an exponent without its leading zero (1e-5, not 1e-05), and checks the fixture so.
text = re.sub(r"e([-+])0(\d)", r"e\1\2", json.dumps({"cases": cases}, indent=2)) + "\n"
OUT.write_text(text)
print(text)
