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
- pointMass: one arm too narrow to place beside a wide one, taken as a point at its mean: P(B > A) and B's expected
  loss as A's regularized beta at that point, and the lift interval's ends from A's quantiles about it;
- liftLower: the lower end of the 95% interval of pB/pA - 1 for arms (1, 2) and (3, 3) with prior (1, 1/16), the root
  of the lift's distribution function, itself a quadrature.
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


def prior_shapes(successes: float, trials: float, prior: tuple[float, float]) -> tuple[mp.mpf, mp.mpf]:
    return mp.mpf(successes) + prior[0], mp.mpf(trials) - mp.mpf(successes) + prior[1]


def point_of(shape: tuple[mp.mpf, mp.mpf]) -> mp.mpf:
    return shape[0] / (shape[0] + shape[1])


def below(shape: tuple[mp.mpf, mp.mpf], x: mp.mpf) -> mp.mpf:
    return mp.betainc(*shape, 0, x, regularized=True)


def quantile(shape: tuple[mp.mpf, mp.mpf], p: mp.mpf) -> mp.mpf:
    return mp.findroot(lambda x: below(shape, x) - p, (mp.mpf("1e-6"), 1 - mp.mpf("1e-6")), solver="anderson")


def point_mass_cases() -> list[dict]:
    half = (0.5, 0.5)
    wide = prior_shapes(1, 14, half)
    narrow = point_of(prior_shapes(1e19, 1e20, half))
    deep = point_of(prior_shapes(1e22, 1e23, half))
    a, b = wide
    loss = point_of(wide) * (1 - below((a + 1, b), narrow)) - narrow * (1 - below(wide, narrow))
    lift_wide = prior_shapes(17, 43, (1, 1))
    lift_point = point_of(prior_shapes(3.8e23, 9.6e23, (1, 1)))
    tail = (1 - mp.mpf("0.9")) / 2
    return [
        {"kind": "pointMass", "arms": "1,14,1E19,1E20,0.5,0.5", "expected": float(below(wide, narrow))},
        {"kind": "pointMass", "arms": "1,14,1E22,1E23,0.5,0.5", "expected": float(below(wide, deep))},
        {"kind": "pointMass", "arms": "1E22,1E23,1,14,0.5,0.5", "expected": float(1 - below(wide, deep))},
        {"kind": "pointMass", "arms": '1,14,1E19,1E20,0.5,0.5,"expected_loss"', "expected": float(loss)},
        {"kind": "pointMass", "arms": '17,43,3.8E23,9.6E23,1,1,"lift_interval",0.9', "expected": float(lift_point / quantile(lift_wide, 1 - tail) - 1)},
        {"kind": "pointMassUpper", "arms": '17,43,3.8E23,9.6E23,1,1,"lift_interval",0.9', "expected": float(lift_point / quantile(lift_wide, tail) - 1)},
    ]


def beta_density(x: mp.mpf, shape: tuple[mp.mpf, mp.mpf]) -> mp.mpf:
    a, b = shape
    return x ** (a - 1) * (1 - x) ** (b - 1) / mp.beta(a, b)


cases = [{"kind": "placed", "arms": arms, "expected": float(placed_probability(*counts))} for arms, counts in PLACED_ARMS]
cases.append({"kind": "narrowB", "arms": "149533581377536,149533581377536,1E26,1E26+67E10", "expected": float(narrow_b())})
cases.extend(point_mass_cases())
cases.append({"kind": "liftLower", "arms": '1,2,3,3,1,0.0625,"lift_interval"', "expected": float(lift_lower())})
# Prettier writes an exponent without its leading zero (1e-5, not 1e-05), and checks the fixture so.
text = re.sub(r"e([-+])0(\d)", r"e\1\2", json.dumps({"cases": cases}, indent=2)) + "\n"
OUT.write_text(text)
print(text)
