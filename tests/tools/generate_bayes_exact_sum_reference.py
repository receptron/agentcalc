# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for BAYES.ABTEST's probability where the engine takes the exact finite sum (an arm's α whole and
at most EXACT_TERMS), including arms whose counts are so large that ln B(αA, βA) is of order the counts.

Writes tests/engine/fixtures/bayes-exact-sum-reference.json and beta-shift-ratio-reference.json (ln[B(q, p + r)/B(q, p)]
for the exact sum's first term, by four loggammas), which tests/engine/test_bayesExactSum.ts compares against.
Each arm's shape is the double the engine forms, prior + successes and prior + (trials - successes); P(pB > pA) is then
Evan Miller's sum over B's whole α, sum_i B(αA + i, βA + βB) / ((βB + i) B(1 + i, βB) B(αA, βA)), or 1 minus the
same sum over A's where only A's α is summable, taken with digits past the largest shape's magnitude so no term
loses any, and on that route with digits past the smallest double's as well, so 1 minus the sum keeps a tail that small.
On that route the engine takes an answer below a quarter from its quadrature instead; a row whose trials reach the
large-count quadrature's (LARGE_COUNT) is marked `largeCountQuadrature`, held to that quadrature's own agreement.
The seeded batches keep only answers strictly between 0 and 1, so each says more than the clamp to [0, 1] does.
Regenerate with:  uv run tests/tools/generate_bayes_exact_sum_reference.py  (then `yarn format` for the committed layout)
"""

import json
import math
import random
from decimal import ROUND_DOWN, Decimal
from pathlib import Path

import mpmath as mp

FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
OUT = FIXTURES / "bayes-exact-sum-reference.json"
SHIFT_OUT = FIXTURES / "beta-shift-ratio-reference.json"
EXACT_TERMS = 10000
# isLargeCount's cutoff, 1 / (2^-52 · 2^20): trials from here take the large-count quadrature.
LARGE_COUNT = 2**32
# The mirrored route answers below this from the quadrature rather than as 1 minus the exact sum.
QUADRATURE_TAIL = 0.25
LITERAL_DIGITS = 15
# Digits beyond the largest shape's magnitude: ln Γ of a shape near 10^k needs k digits before its fraction starts.
SPARE_DIGITS = 40
# Digits for an answer down to the smallest double, about 10^-324, after a cancellation: 1 - sum on the mirrored route,
# and the four loggammas of a shift ratio.
MIRROR_GUARD_DIGITS = 330
# (successes A, trials A, successes B, trials B[, prior a, prior b]).
LISTED_ARMS = [
    # B uniform, so P(pB > pA) = 1 - E[pA]: the counts the exact sum lost every digit at.
    ("1E15", "3E15", "0", "0"),
    ("2E13", "7E13", "0", "0"),
    ("4E11", "9E11", "0", "0"),
    ("4867328302979890", "7700000000000000", "0", "0"),
    # The same arms swapped: only A's α is summable, so the answer is 1 minus the sum over A.
    ("0", "0", "1E15", "3E15"),
    ("0", "0", "4867328302979890", "7700000000000000"),
    # Rare successes in huge trials on both sides.
    ("5", "1E15", "7", "1E15"),
    ("100", "1E14", "120", "1E14"),
    ("9000", "1E15", "9500", "1E15"),
    ("3", "1E300", "4", "1E300"),
    ("5", "1E15", "7", "1E15", "1", "0.5"),
    # A's α huge beside a summable B of moderate counts.
    ("1E15", "3E15", "3", "7"),
    ("1E15", "3E15", "300", "1000", "2", "3"),
    # A first term whose logarithm is finite but past what a power of 2 can split off: the answer is 0, or 1 mirrored.
    ("1E308", "1E308", "0", "1E308"),
    ("0", "1E308", "1E308", "1E308"),
    # Every term below the smallest normal double: the answer, about 1E-320, is a sum of subnormal terms.
    ("1", "1", "9999", "1E164"),
    # Mirrored small tails, which 1 minus a sum near 1 would hold only to the sum's absolute rounding.
    ("9999", "19998", "10267", "22033"),
    # A's α rounds to 10000 beside the prior, B's stays 9E-13: the mirrored walk starts at a tiny α beside huge βs.
    ("10000", "1E308", "0", "1E303", "9E-13", "1"),
    # A's β of 1E-309 puts its tail out where no double holds the logit: the quadrature takes that part in closed form.
    ("1", "1", "0", "0", "1E-310", "1E-309"),
    # B's α tiny beside a huge β: P(pB > x) falls on the scale 1/βB, far below A's bulk, where A's density meets it.
    ("3", "5", "0", "1E9", "1E-16", "1"),
    ("3", "5", "0", "1E9", "1E-16", "1.5"),
    ("3", "5", "0", "1E15", "1E-16", "1"),
    # A's mean small enough that its breaks below the mean straddle that region far apart, at both count regimes.
    ("9", "1E6", "0", "4E9", "1E-16", "1"),
    ("9", "1E6", "0", "1E10", "1E-16", "1"),
    # A's second shape as large as B's: A's own decay sets where that region lies as much as B's.
    ("700", "1E50", "0", "1.5E50", "1E-16", "1"),
    # A's β near the smallest double: its tail's bound over t overflows, or its integrand reaches the subnormal range.
    ("1", "1", "0", "0", "1E-320", "1E-307"),
    ("0", "0", "10000", "10001", "1", "1E-307"),
    ("1", "1", "0", "0", "1E-320", "1E-305"),
]
# (q, p, r) for ln[B(q, p + r)/B(q, p)]: tiny, huge and ordinary shapes on both sides of Stirling's reach in p.
SHIFT_RATIO_SHAPES = [
    (9e-13, 1e303, 1e308),
    (1e15 + 1, 2e15 + 1, 1.0),
    (6.0, 1e15, 1e15),
    (10.0, 10.0, 10.0),
    (1e300, 1e300, 5.0),
    (16313.0, 18783590.0, 7725868.0),
    (1.0, 1e300, 1.0),
    (2.5, 0.5, 3.0),
    (1e-300, 5.0, 1e5),
    (3.0, 12.0, 1e-20),
    # q + p + r past the largest double, so Stirling's terms form their quotients as ratios to the larger.
    (1e308, 5e307, 5e307),
]
SEED = 909
SEEDED_CASES = 40
PRIORS = [(1.0, 1.0), (1.0, 0.5), (2.0, 3.0), (1.0, 1e-3), (1.0, 50.0)]
TRIAL_DECADES = [6, 12, 17, 40, 300]
B_SUCCESS_CAPS = [5, 50, 500, 9000]
# Mirrored arms: A's successes summable, B's past EXACT_TERMS, B's rate set a z-score from A's so the tails span decades.
MIRRORED_SEED = 966
MIRRORED_CASES = 24
MIRRORED_PRIORS = [(1.0, 1.0), (1.0, 0.5), (2.0, 3.0), (1.0, 50.0), (3.0, 0.25)]
MIRRORED_B_SUCCESSES = (EXACT_TERMS, 6 * EXACT_TERMS)
MIRRORED_RATE_DECADES = (-6, -0.05)
MIRRORED_Z_SCORES = (-9, 1)
# Mirrored arms whose B has no successes beside a prior α that rounds away against A's: B's α tiny, its β up to past
# LARGE_COUNT, so P(pB > pA) lies where A's density near 0 meets B's distribution.
TAIL_PRODUCT_SEED = 973
TAIL_PRODUCT_CASES = 24
TAIL_PRODUCT_PRIOR_ALPHAS = (1e-16, 1e-30, 1e-300)
TAIL_PRODUCT_PRIOR_BETAS = (1.0, 1.5, 0.5, 4.0)
TAIL_PRODUCT_A_COUNTS = 60
TAIL_PRODUCT_A_FAILURE_DECADES = (0, 7)
TAIL_PRODUCT_B_DECADES = (1, 16)
COMPARABLE_DECAY_SEED = 9731
COMPARABLE_DECAY_CASES = 12
COMPARABLE_DECAY_A_COUNTS = 1000
COMPARABLE_DECAY_A_FAILURE_DECADES = (6, 50)
COMPARABLE_DECAY_B_RATIO_DECADES = (0, 1.5)
# Mirrored arms with A's β a prior β far below 1, so much of A's mass lies past where a double holds the logit; B's α is
# a prior that rounds away against A's, or past EXACT_TERMS.
FAR_TAIL_SEED = 972
FAR_TAIL_CASES = 16
FAR_TAIL_PRIOR_ALPHAS = (1e-320, 1e-16, 1.0, 2.0)
FAR_TAIL_PRIOR_BETAS = (1e-10, 1e-50, 1e-200, 1e-300, 1e-305, 1e-307)
FAR_TAIL_COUNTS = 50


def literal_value(text):
    """A formula literal as the engine reads it: its first 15 significant digits kept and the rest dropped."""
    value = Decimal(text)
    if value == 0:
        return 0.0
    return float(value.quantize(Decimal(1).scaleb(value.adjusted() - (LITERAL_DIGITS - 1)), rounding=ROUND_DOWN))


def shapes(arms):
    sa, na, sb, nb = (literal_value(value) for value in arms[:4])
    pa, pb = (literal_value(value) for value in arms[4:]) if len(arms) > 4 else (1.0, 1.0)
    return pa + sa, pb + (na - sa), pa + sb, pb + (nb - sb)


def summable(alpha):
    return alpha == int(alpha) and alpha <= EXACT_TERMS


def miller_sum(aa, ba, ab, bb):
    q, p, r = mp.mpf(aa), mp.mpf(ba), mp.mpf(bb)
    term = mp.exp(mp.loggamma(p + r) + mp.loggamma(q + p) - mp.loggamma(p) - mp.loggamma(q + p + r))
    total = mp.mpf(0)
    for i in range(int(ab)):
        total += term
        term = term * (q + i) * (r + i) / ((q + p + r + i) * (1 + i))
    return total


def probability(aa, ba, ab, bb):
    mp.mp.dps = SPARE_DIGITS + int(math.log10(max(aa, ba, ab, bb, ba + bb))) + 1
    if summable(ab):
        return miller_sum(aa, ba, ab, bb)
    mp.mp.dps += MIRROR_GUARD_DIGITS
    return 1 - miller_sum(ab, bb, aa, ba)


def text(value):
    return ("%.15g" % value).replace("e+", "E+").replace("e-", "E-")


def seeded_arms(rng):
    pa, pb = rng.choice(PRIORS)
    na = float(round(10 ** rng.uniform(0, rng.choice(TRIAL_DECADES))))
    nb = float(round(10 ** rng.uniform(0, rng.choice(TRIAL_DECADES))))
    sb = float(rng.randint(0, int(min(nb, rng.choice(B_SUCCESS_CAPS)))))
    sa = float(math.floor(rng.random() * na)) if rng.random() < 0.5 else float(min(na, round(sb * na / nb * rng.uniform(0.8, 1.25))) if nb > 0 else 0.0)
    return tuple(text(value) for value in (sa, na, sb, nb, pa, pb))


def mirrored_arms(rng):
    pa, pb = rng.choice(MIRRORED_PRIORS)
    sa, sb = rng.randint(1, EXACT_TERMS - int(pa)), rng.randint(*MIRRORED_B_SUCCESSES)
    rate_a = 10 ** rng.uniform(*MIRRORED_RATE_DECADES)
    rate_b = rate_a * (1 + rng.uniform(*MIRRORED_Z_SCORES) * math.sqrt(1 / sa + 1 / sb))
    if not 0 < rate_b < 1:
        return None
    return tuple(text(float(value)) for value in (sa, round(sa / rate_a), sb, max(sb, round(sb / rate_b)), pa, pb))


def tail_product_arms(rng):
    pa, pb = rng.choice(TAIL_PRODUCT_PRIOR_ALPHAS), rng.choice(TAIL_PRODUCT_PRIOR_BETAS)
    sa = rng.randint(1, TAIL_PRODUCT_A_COUNTS)
    na = sa + round(10 ** rng.uniform(*TAIL_PRODUCT_A_FAILURE_DECADES))
    nb = round(10 ** rng.uniform(*TAIL_PRODUCT_B_DECADES))
    return tuple(text(float(value)) for value in (sa, na, 0, nb, pa, pb))


def comparable_decay_arms(rng):
    pb = rng.choice(TAIL_PRODUCT_PRIOR_BETAS)
    sa = rng.randint(1, COMPARABLE_DECAY_A_COUNTS)
    na = sa + round(10 ** rng.uniform(*COMPARABLE_DECAY_A_FAILURE_DECADES))
    nb = round(na * 10 ** rng.uniform(*COMPARABLE_DECAY_B_RATIO_DECADES))
    return tuple(text(float(value)) for value in (sa, na, 0, nb, TAIL_PRODUCT_PRIOR_ALPHAS[0], pb))


def far_tail_arms(rng):
    pa, pb = rng.choice(FAR_TAIL_PRIOR_ALPHAS), rng.choice(FAR_TAIL_PRIOR_BETAS)
    sa = rng.randint(1, FAR_TAIL_COUNTS)
    sb = 0 if pa < 1 else rng.randint(EXACT_TERMS + 1, 3 * EXACT_TERMS)
    nb = sb + rng.randint(0, FAR_TAIL_COUNTS)
    return tuple(text(float(value)) for value in (sa, sa, sb, nb, pa, pb))


def takes_large_count_quadrature(arms, answer):
    trials = (literal_value(arms[1]), literal_value(arms[3]))
    return not summable(shapes(arms)[2]) and answer < QUADRATURE_TAIL and max(trials) >= LARGE_COUNT


def case(arms):
    sa, na, sb, nb = (literal_value(value) for value in arms[:4])
    aa, ba, ab, bb = shapes(arms)
    if sa > na or sb > nb or not (summable(ab) or summable(aa)) or not math.isfinite(ba + bb):
        return None
    answer = float(probability(aa, ba, ab, bb))
    entry = {"formula": "=BAYES.ABTEST(%s)" % ",".join(arms), "expected": [answer]}
    return {**entry, "largeCountQuadrature": True} if takes_large_count_quadrature(arms, answer) else entry


def shift_ratio(q, p, r):
    # The loggammas cancel to an answer that can be as small as the smallest double.
    mp.mp.dps = SPARE_DIGITS + int(math.log10(max(q, p, r))) + 2 + MIRROR_GUARD_DIGITS
    q, p, r = mp.mpf(q), mp.mpf(p), mp.mpf(r)
    return float(mp.loggamma(p + r) + mp.loggamma(q + p) - mp.loggamma(p) - mp.loggamma(q + p + r))


def informative(entry):
    return entry is not None and 0 < entry["expected"][0] < 1


def seeded_batch(seed, count, draw):
    rng = random.Random(seed)
    batch = []
    while len(batch) < count:
        arms = draw(rng)
        entry = case(arms) if arms else None
        batch += [entry] if informative(entry) else []
    return batch


def main():
    cases = [case(arms) for arms in LISTED_ARMS]
    seeded = (
        seeded_batch(SEED, SEEDED_CASES, seeded_arms)
        + seeded_batch(MIRRORED_SEED, MIRRORED_CASES, mirrored_arms)
        + seeded_batch(TAIL_PRODUCT_SEED, TAIL_PRODUCT_CASES, tail_product_arms)
        + seeded_batch(COMPARABLE_DECAY_SEED, COMPARABLE_DECAY_CASES, comparable_decay_arms)
        + seeded_batch(FAR_TAIL_SEED, FAR_TAIL_CASES, far_tail_arms)
    )
    OUT.write_text(json.dumps({"cases": [entry for entry in cases if entry] + seeded}, indent=1) + "\n")
    shifts = [{"shapes": list(shapes), "expected": shift_ratio(*shapes)} for shapes in SHIFT_RATIO_SHAPES]
    SHIFT_OUT.write_text(json.dumps({"cases": shifts}, indent=1) + "\n")


if __name__ == "__main__":
    main()
