# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for BAYES.ABTEST at ordinary counts beside extreme priors, and for the expected loss below B's mean.

Writes tests/engine/fixtures/bayes-extreme-prior-reference.json, which tests/engine/test_bayesExtremePriors.ts compares
against, its cases in two kinds. Each arm's shapes are the doubles the engine forms, prior + (trials - successes), then:
- formulas: P(B > A) or E[max(pA - pB, 0)] as the integral over t = logit(x) of A's density times P(pB > x) or
  x I_x(aB, bB) - mB I_x(aB + 1, bB), at 60 digits, with breaks every 1/8 across both arms' logit centres and finer
  ones about the integrand's peak; or by its closed form where the arms have one;
- points: x I_x(a, b) - m I_x(a + 1, b) at a point x below the mean, at 60 digits.
Regenerate with:  uv run tests/tools/generate_bayes_extreme_prior_reference.py  (then `yarn format` for the committed layout)
"""

import json
from math import comb
from pathlib import Path

import mpmath as mp

mp.mp.dps = 60
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "bayes-extreme-prior-reference.json"
BREAKS_PER_UNIT = 8
GRID_MARGIN = 15
# Breaks this dense, this far either side of the integrand's peak over t: the grid alone is too coarse to place it.
PEAK_BREAKS_PER_UNIT = 200
PEAK_REACH = 3
QUANTILE_BISECTIONS = 200
SMALLEST_NORMAL = mp.mpf(2) ** -1022
GAMMA_BREAK_STEP = 4
# Units of ln pB below B's logarithmic centre, and of its spread about it, that b_log_probability's breaks span, and
# its breaks per unit: at the grid's density the 60-digit quadrature stops short of the answer's last digits.
B_LOG_REACH = 50
B_LOG_BREAKS_PER_UNIT = 64
DEFAULT_LEVEL = "0.95"
# Beside shapes past 1E300 the log-betas of the equal-arm loss cancel past 300 digits.
EQUAL_ARMS_DIGITS = 400
# A shape below 1E-300 leaves 1 minus a beta ratio that agrees with 1 to past 300 digits.
TINY_SHAPE_DIGITS = 400
# Log-gammas near the largest double less each other, to an answer near the smallest double: both scales cancel.
WHOLE_BETA_B_DIGITS = 800
# Breaks over v = -ln(1 - x) for tiny_alpha_b_probability: a fine grid up to LOG_COMPLEMENT_FINE_END, then a geometric
# one, LOG_COMPLEMENT_DECADE_STEPS a decade, out to 10^LOG_COMPLEMENT_LAST_DECADE, past a tail of rate 1E-3.
LOG_COMPLEMENT_FINE_STEP = mp.mpf(1) / 4
LOG_COMPLEMENT_FINE_END = 50
LOG_COMPLEMENT_DECADE_STEPS = 8
LOG_COMPLEMENT_LAST_DECADE = 8
# A density below e^this, against an answer that is not, leaves no digit of the 60 kept.
NEGLIGIBLE_LOG = -mp.mp.dps * mp.log(10) - 50


def shapes(successes, trials, prior):
    return (mp.mpf(float(prior[0] + successes)), mp.mpf(float(prior[1] + (trials - successes))))


def log_density_t(t, a, b):
    return -a * mp.log1p(mp.exp(-t)) - b * mp.log1p(mp.exp(t)) - mp.log(mp.beta(a, b))


def x_of(t):
    return 1 / (1 + mp.exp(-t))


def upper_tail(t, shape):
    # P(p > x) as I_{1 - x}(b, a): taken as 1 - I_x(a, b), a tiny tail cancels away even at 60 digits.
    return mp.betainc(shape[1], shape[0], 0, 1 / (1 + mp.exp(t)), regularized=True)


def loss_at(x, shape):
    a, b = shape
    return x * mp.betainc(a, b, 0, x, regularized=True) - a / (a + b) * mp.betainc(a + 1, b, 0, x, regularized=True)


def over_logit(arm_a, arm_b, g):
    f = lambda t: mp.exp(log_density_t(t, *arm_a)) * g(t, arm_b)
    centres = [mp.log(s[0]) - mp.log(s[1]) for s in (arm_a, arm_b)]
    low, high = int(min(centres)) - GRID_MARGIN, int(max(centres)) + GRID_MARGIN
    grid = [mp.mpf(k) / BREAKS_PER_UNIT for k in range(low * BREAKS_PER_UNIT, high * BREAKS_PER_UNIT + 1)]
    peak = max(grid, key=lambda t: abs(f(t)))
    near = [peak + mp.mpf(k) / PEAK_BREAKS_PER_UNIT for k in range(-PEAK_REACH * PEAK_BREAKS_PER_UNIT, PEAK_REACH * PEAK_BREAKS_PER_UNIT + 1)]
    return mp.quad(f, [-mp.inf] + sorted(set(grid + near)) + [mp.inf])


def formula_case(counts, prior, part, closed_form=None):
    sa, ta, sb, tb = counts
    arm_a, arm_b = shapes(sa, ta, prior), shapes(sb, tb, prior)
    if closed_form is not None:
        values = closed_form(arm_a, arm_b)
    elif part == "prob_b_better":
        values = over_logit(arm_a, arm_b, upper_tail)
    else:
        values = over_logit(arm_a, arm_b, lambda t, shape: loss_at(x_of(t), shape))
    args = ",".join(str(v) for v in (*counts, *prior))
    expected = [float(v) for v in values] if isinstance(values, list) else [float(values)]
    return {"kind": "formula", "formula": '=BAYES.ABTEST(%s,"%s")' % (args, part), "expected": expected}


def point_case(x, a, b):
    value = loss_at(mp.mpf(x), (mp.mpf(a), mp.mpf(b)))
    assert SMALLEST_NORMAL < value < 1, (x, a, b, value)
    return {"kind": "point", "x": x, "alpha": a, "beta": b, "expected": float(value)}


def point_mass_loss(arm_a, arm_b):
    # Beta(e, e) for a tiny e is 0 or 1 with chance 1/2 each, to O(e): A loses 1 only where A is 1 and B is 0.
    return mp.mpf(1) / 4


def beta_one_probability(arm_a, arm_b):
    # A ~ Beta(a, 1): P(pA < y) = y^a, so P(B > A) = E[pB^a].
    return mp.beta(arm_b[0] + arm_a[0], arm_b[1]) / mp.beta(*arm_b)


def a_alpha_one_probability(arm_a, arm_b):
    # A ~ Beta(1, b): P(pA < y) = 1 - (1 - y)^b, so P(B > A) = 1 - E[(1 - pB)^b].
    with mp.workdps(TINY_SHAPE_DIGITS):
        return 1 - mp.beta(arm_b[0], arm_b[1] + arm_a[1]) / mp.beta(*arm_b)


def b_beta_one_probability(arm_a, arm_b):
    # B ~ Beta(n, 1): P(pB > y) = 1 - y^n, so P(B > A) = 1 - E[pA^n].
    with mp.workdps(TINY_SHAPE_DIGITS):
        return 1 - mp.beta(arm_a[0] + arm_b[0], arm_a[1]) / mp.beta(*arm_a)


def tiny_alpha_b_probability(arm_a, arm_b):
    # B's alpha tiny: to a relative O(aB), P(pB > x) = sum_k e^(-(bB + k) v) / (bB + k) / B(aB, bB) over v = -ln(1 - x),
    # integrated against A's density over v, x^(aA - 1) e^(-bA v) / B(aA, bA), with no logit past the largest double.
    (aa, ba), (ab, bb) = arm_a, arm_b
    log_beta_a = mp.log(mp.beta(aa, ba))

    def integrand(v):
        log_density = (aa - 1) * mp.log(-mp.expm1(-v)) - ba * v - log_beta_a
        if log_density < NEGLIGIBLE_LOG:
            return mp.mpf(0)
        terms = int(mp.ceil(-NEGLIGIBLE_LOG / v)) + 1
        return mp.exp(log_density) * mp.fsum(mp.exp(-(bb + k) * v) / (bb + k) for k in range(terms))

    fine = [LOG_COMPLEMENT_FINE_STEP * k for k in range(1, int(LOG_COMPLEMENT_FINE_END / LOG_COMPLEMENT_FINE_STEP))]
    steps = LOG_COMPLEMENT_DECADE_STEPS
    coarse = [mp.mpf(10) ** (mp.mpf(k) / steps) for k in range(2 * steps, LOG_COMPLEMENT_LAST_DECADE * steps)]
    breaks = sorted(set(fine + [v for v in coarse if v > LOG_COMPLEMENT_FINE_END]))
    return mp.quad(integrand, breaks + [mp.inf]) / mp.beta(ab, bb)


def b_beta_one_loss(arm_a, arm_b):
    # B ~ Beta(b, 1): the loss is the integral of y^b P(pA > y) dy, E[pA^(b + 1)] / (b + 1).
    b = arm_b[0]
    return mp.beta(arm_a[0] + b + 1, arm_a[1]) / mp.beta(*arm_a) / (b + 1)


def exponential_loss(arm_a, arm_b):
    # Beta(a, 1) arms: -ln p is exponential with rate a, and E[max(pA - pB, 0)] is rational in the rates.
    ra, rb = arm_a[0], arm_b[0]
    return ra / (ra + rb + 1) - rb / (rb + 1) + rb / (ra + rb + 1)


def beta_one_loss(arm_a, arm_b):
    # A ~ Beta(1, n): P(pA > y) = (1 - y)^n, so the loss is E[(1 - pB)^(n + 1)] / (n + 1).
    n = arm_a[1]
    return mp.beta(arm_b[0], arm_b[1] + n + 1) / mp.beta(*arm_b) / (n + 1)


# Beside a prior beta this far beyond the arms' alphas, each arm is Gamma(alpha) / beta to a relative O(alpha / beta),
# far below a double's spacing, and the arms' betas round to the same double. mpmath's beta functions lose such shapes.
def gamma_probability(arm_a, arm_b):
    # P(G_B > G_A) = P(G_A / (G_A + G_B) < 1/2), G_A / (G_A + G_B) ~ Beta(a_A, a_B).
    return mp.betainc(arm_a[0], arm_b[0], 0, mp.mpf(1) / 2, regularized=True)


def gamma_ratio_probability(arm_a, arm_b):
    # Both betas huge: each arm is Gamma(alpha) / beta, so P(pB > pA) = P(G_A / (G_A + G_B) < bA / (bA + bB)).
    (aa, ba), (ab, bb) = arm_a, arm_b
    return mp.betainc(aa, ab, 0, ba / (ba + bb), regularized=True)


def b_log_probability(arm_a, arm_b):
    # Beside a B far below A, P(pB > x) is too deep a tail for mpmath's betainc where A's density weights it; the
    # integral of I_y(aA, bA) against B's density over u = ln y needs only A's distribution near 0, which is not.
    (aa, ba), (ab, bb) = arm_a, arm_b
    log_beta_b = mp.log(mp.beta(ab, bb))
    f = lambda u: mp.exp(ab * u + (bb - 1) * mp.log1p(-mp.exp(u)) - log_beta_b) * mp.betainc(aa, ba, 0, mp.exp(u), regularized=True)
    centre, spread = mp.log(ab / (ab + bb)), mp.sqrt(1 / ab + 1 / (ab + bb))
    per = B_LOG_BREAKS_PER_UNIT
    grid = [mp.mpf(k) / per for k in range(int(centre - B_LOG_REACH) * per, 0)]
    near = [centre + spread * k / per for k in range(-B_LOG_REACH * per, B_LOG_REACH * per + 1)]
    return mp.quad(f, [-mp.inf] + sorted(set(grid + [u for u in near if u < 0])) + [0])


def whole_beta_a_probability(arm_a, arm_b):
    # A's second shape whole: reflected (p -> 1 - p), P(pB > pA) = P(pA' > pB') for A' = (bB, aB) and B' = (bA, aA),
    # whose first shape is whole, so Miller's finite sum over it is exact.
    (aa, ba), (ab, bb) = arm_a, arm_b
    q, p, r = bb, ab, aa
    term = mp.exp(mp.loggamma(p + r) + mp.loggamma(q + p) - mp.loggamma(p) - mp.loggamma(q + p + r))
    total = mp.mpf(0)
    for i in range(int(ba)):
        total += term
        term = term * (q + i) * (r + i) / ((q + p + r + i) * (1 + i))
    return total


def wide_whole_beta_a_probability(arm_a, arm_b):
    # whole_beta_a_probability beside shapes near the largest double, whose log-gammas cancel past 60 digits.
    with mp.workdps(WHOLE_BETA_B_DIGITS):
        return whole_beta_a_probability(arm_a, arm_b)


def whole_beta_b_probability(arm_a, arm_b):
    # B's second shape whole: P(pB > pA) = 1 - P(pA > pB), the latter Miller's sum with the arms' roles exchanged.
    with mp.workdps(WHOLE_BETA_B_DIGITS):
        return 1 - whole_beta_a_probability(arm_b, arm_a)


def beta_quantile(a, b, p):
    low, high = mp.mpf(0), mp.mpf(1)
    for _ in range(QUANTILE_BISECTIONS):
        middle = (low + high) / 2
        low, high = (middle, high) if mp.betainc(a, b, 0, middle, regularized=True) < p else (low, middle)
    return (low + high) / 2


def gamma_lift(arm_a, arm_b, level=DEFAULT_LEVEL):
    # pB / pA = G_B / G_A = W / (1 - W), W ~ Beta(a_B, a_A).
    tail = (1 - mp.mpf(level)) / 2
    return [(lambda w: w / (1 - w) - 1)(beta_quantile(arm_b[0], arm_a[0], p)) for p in (tail, 1 - tail)]


def gamma_loss(arm_a, arm_b):
    # E[max(G_A - G_B, 0)] / beta = the integral of P(G_B <= y) P(G_A > y) dy, over beta.
    ga, gb = arm_a[0], arm_b[0]
    f = lambda y: mp.gammainc(gb, 0, y, regularized=True) * mp.gammainc(ga, y, mp.inf, regularized=True)
    # The product peaks narrowly between the two shapes: breaks every GAMMA_BREAK_STEP place it.
    breaks = [mp.mpf(k) * GAMMA_BREAK_STEP for k in range(int(2 * max(ga, gb) / GAMMA_BREAK_STEP) + 2)]
    return mp.quad(f, breaks + [mp.inf]) / arm_a[1]


def beta_above_half(p, q):
    # P(W > 1/2) for W ~ Beta(p, q) with whole shapes: P(Bin(p + q - 1, 1/2) < p), summed exactly.
    n = p + q - 1
    return mp.mpf(sum(comb(n, k) for k in range(p))) / mp.mpf(2) ** n


def whole_gamma_loss(arm_a, arm_b):
    # Gamma limit with whole alphas: E[max(G_A - G_B, 0)] = a P(G_(a+1) > G_b) - b P(G_a > G_(b+1)), over beta.
    a, b = int(arm_a[0]), int(arm_b[0])
    return (a * beta_above_half(a + 1, b) - b * beta_above_half(a, b + 1)) / arm_a[1]


def half_gamma_loss(arm_a, arm_b):
    # Gamma limit of two Gamma(1/2) arms: E[max(G - G', 0)] = 1/pi, over beta.
    return 1 / (mp.pi * arm_a[1])


def mirrored_exponential_loss(arm_a, arm_b):
    # 1 - p ~ Beta(b, 1) for p ~ Beta(1, b): the loss is that of the mirrored arms, B's first.
    return exponential_loss(arm_b[::-1], arm_a[::-1])


def tiny_beta_b_loss(arm_a, arm_b):
    # A ~ Beta(a, 1), B ~ Beta(n, e) with n whole and e tiny: to a relative O(e), P(pB < y) = e (-ln(1 - y) - sum_{k<n} y^k / k),
    # and the loss is its integral times P(pA > y) = 1 - y^a.
    a, n, e = arm_a[0], int(arm_b[0]), arm_b[1]
    below = lambda y: -mp.log(1 - y) - sum(y**k / k for k in range(1, n))
    return e * mp.quad(lambda y: below(y) * (1 - y**a), [0, 0.5, 0.9, 0.99, 1])


def u_shaped_a_loss(arm_a, arm_b):
    # A ~ Beta(a, b) with both tiny, B ~ Beta(1, b): to a relative O(a + b), A is 1 with probability a / (a + b) and
    # else 0, so the loss is that probability times E[1 - pB] = b / (1 + b).
    a, b = arm_a
    return a / (a + b) * arm_b[1] / (1 + arm_b[1])


def next_beta_half_probability(arm_a, arm_b):
    # Equal αs far past βA², βB = βA + 1, both whole: 1 - p is Gamma(β) / α, so P(pB > pA) = I_1/2(βA + 1, βA),
    # which is P(Bin(2 βA, 1/2) > βA) = 1/2 - C(2 βA, βA) / 2^(2 βA + 1).
    n = arm_a[1]
    return mp.mpf(1) / 2 - mp.binomial(2 * n, n) / mp.mpf(2) ** (2 * n + 1)


def half_point_a_probability(arm_a, arm_b):
    # A symmetric about 1/2: P(pB > pA) is P(pB > 1/2) plus a term of order Var(A), far below a double's spacing here.
    assert arm_a[0] == arm_a[1]
    return mp.betainc(arm_b[1], arm_b[0], 0, mp.mpf(1) / 2, regularized=True)


def equal_arms_half(arm_a, arm_b):
    return mp.mpf(1) / 2


def equal_arms_loss(arm_a, arm_b):
    # Independent arms alike: E[max(X - Y, 0)] = E|X - Y| / 2 = 2 B(2a, 2b) / ((a + b) B(a, b)^2).
    with mp.workdps(EQUAL_ARMS_DIGITS):
        a, b = mp.mpf(arm_a[0]), mp.mpf(arm_a[1])
        log_beta = lambda p, q: mp.loggamma(p) + mp.loggamma(q) - mp.loggamma(p + q)
        return mp.exp(mp.log(2) + log_beta(2 * a, 2 * b) - mp.log(a + b) - 2 * log_beta(a, b))


def gamma_point(x, a, b):
    # Gamma limit beside a huge b: pB is G / b, so E[max(x - pB, 0)] = (y P(a, y) - a P(a + 1, y)) / b at y = x b.
    y = mp.mpf(x) * mp.mpf(b)
    value = (y * mp.gammainc(a, 0, y, regularized=True) - a * mp.gammainc(a + 1, 0, y, regularized=True)) / mp.mpf(b)
    return {"kind": "point", "x": x, "alpha": a, "beta": b, "expected": float(value)}


def main():
    one = 1
    formulas = [
        formula_case((1, 1, 1, 2), (0.5, 1e-20), "prob_b_better"),
        formula_case((0, 0, 0, 0), (1e-20, one), "expected_loss", exponential_loss),
        formula_case((0, 951, 480, 592), (one, one), "expected_loss", beta_one_loss),
        formula_case((224, 896, 311, 370), (0.4202391135801815, 1.4235136862682347), "expected_loss"),
        formula_case((0, 5, 3, 9), (one, 1e300), "expected_loss", gamma_loss),
        formula_case((0, 350, 550, 550), (one, one), "expected_loss", beta_one_loss),
        formula_case((0, 0, 0, 0), (1e-200, 1e-200), "expected_loss", point_mass_loss),
        formula_case((8999, 8999, 9999, 9999), (one, 1e280), "expected_loss", whole_gamma_loss),
        formula_case((0, 0, 0, 0), (0.5, 1e308), "expected_loss", half_gamma_loss),
        formula_case((0, 0, 0, 0), (one, 1e-20), "expected_loss", mirrored_exponential_loss),
        formula_case((0, 0, 0, 0), (one, 1e-200), "expected_loss", mirrored_exponential_loss),
        formula_case((5, 10, 6, 10), (one, one), "expected_loss"),
        formula_case((6, 10, 7, 10), (one, one), "expected_loss"),
        formula_case((0, 0, 0, 0), (1e308, 3), "prob_b_better", equal_arms_half),
        formula_case((0, 0, 0, 0), (one, 1e308), "prob_b_better", equal_arms_half),
        formula_case((0, 4294967296, 0, 4294967296), (one, 1e308), "prob_b_better", equal_arms_half),
        formula_case((0, 0, 0, 0), (1e-8, 1e308), "expected_loss", equal_arms_loss),
        formula_case((0, 0, 0, 0), (1e308, 1e-8), "expected_loss", equal_arms_loss),
        formula_case((0, 0, 0, 0), (1e-8, 1e307), "expected_loss", equal_arms_loss),
        formula_case((0, 0, 1, 1), (1e-20, 1e-20), "expected_loss", u_shaped_a_loss),
        formula_case((0, 0, 1, 1), (1e-200, 1e-200), "expected_loss", u_shaped_a_loss),
        formula_case((0, 0, 1, 1), (1e-21, 1e-20), "expected_loss", u_shaped_a_loss),
        formula_case((0, 3999999999, 19, 19), (one, one), "expected_loss", beta_one_loss),
        formula_case((0, 0, 0, 0), (2.51e-307, one), "prob_b_better", equal_arms_half),
        formula_case((0, 0, 0, 0), (2.51e-307, one), "expected_loss", equal_arms_loss),
        formula_case((0, 0, 2, 2), (one, 1e308), "prob_b_better", gamma_probability),
        formula_case((2, 2, 0, 0), (one, 1e308), "prob_b_better", gamma_probability),
        formula_case((5, 6, 3, 3), (one, 1e-310), "expected_loss", tiny_beta_b_loss),
        formula_case((0, 0, 0, 0), (one, 1e308), "expected_loss", gamma_loss),
        formula_case((0, 529, 536, 536), (one, one), "expected_loss", beta_one_loss),
        formula_case((1165, 1165, 0, 299), (0.5, one), "prob_b_better", beta_one_probability),
        formula_case((0, 300, 100, 100), (3, one), "expected_loss", b_beta_one_loss),
        formula_case((583, 583, 24, 596), (0.5, 0.5), "prob_b_better"),
        formula_case((2055, 2953, 7, 9), (one, 0.0030164859592923822), "prob_b_better"),
        formula_case((67, 95, 169, 825), (0.002312583328608707, 9.727485961244828e203), "prob_b_better", gamma_probability),
        formula_case((3, 3, 240, 1133), (0.028653479729479386, 1e200), "lift_interval", gamma_lift),
        formula_case((74, 88, 2, 2), (0.01278171750978006, 1.0900087300692756e154), "lift_interval", gamma_lift),
        formula_case((17, 18, 473, 673), (6.998068624357226e-280, 3.8033984948694374e106), "expected_loss", gamma_loss),
        # B far below A on the quadrature route: P(pB > pA)'s integrand lies where A's density near 0 meets B's tail.
        formula_case((3, 5, 0, 1000000000), (0.001, one), "prob_b_better", b_log_probability),
        formula_case((3, 5, 0, 1000000000000), (0.01, 1.5), "prob_b_better", b_log_probability),
        formula_case((3, 5, 0, 1000000000000000), (0.001, one), "prob_b_better", b_log_probability),
        formula_case((20, 30, 0, 100000000), (0.1, one), "prob_b_better", b_log_probability),
        formula_case((50, 60, 0, 1000000), (1.5, one), "prob_b_better", b_log_probability),
        formula_case((10, 12, 0, 145987), (0.5, one), "prob_b_better", b_log_probability),
        formula_case((4, 7, 0, 23759022), (0.001, 0.001), "prob_b_better", b_log_probability),
        formula_case((9, 1000000, 0, 4000000000), (1e-8, one), "prob_b_better", whole_beta_a_probability),
        formula_case((700, 1e50, 0, 1.5e50), (0.5, one), "prob_b_better", gamma_ratio_probability),
        # Both means near 1: the breaks for B far below A must not be placed there.
        formula_case((4000000000, 4000000000, 4000000000, 4000001000), (0.5, 3), "prob_b_better", whole_beta_a_probability),
        formula_case((100000000, 100000000, 100000000, 100000150), (0.5, 3), "prob_b_better", whole_beta_a_probability),
        # The product's mean exactly twice B's: the boundary of B's gamma tail, where the breaks are placed.
        formula_case((4, 8, 1, 8), (0.5, 0.5), "prob_b_better"),
        # A prior β below the smallest normal double: A's tail past FAR_LOGIT is taken in closed form.
        formula_case((1, 1, 1, 1), (0.5, 1e-310), "prob_b_better", equal_arms_half),
        # A's β the smallest double: its density over t is subnormal everywhere, B(αA, βA) past the largest double.
        formula_case((0, 0, 10001, 10002), (1e-16, 5e-324), "prob_b_better", b_beta_one_probability),
        formula_case((0, 0, 10000000000, 10000000001), (1e-16, 5e-324), "prob_b_better", b_beta_one_probability),
        # Answers below the smallest normal double, taken again lifted, with much of their value past FAR_LOGIT.
        formula_case((1, 1, 0, 0), (1e-200, 0.001), "prob_b_better", a_alpha_one_probability),
        formula_case((10000000000, 10000000000, 0, 0), (1e-314, 0.001), "prob_b_better", tiny_alpha_b_probability),
        # A's centre past FAR_LOGIT: its density turns about ln aA, where B's distribution falls, far below the ceiling.
        formula_case((0, 0, 0, 2), (1e305, 1e-300), "prob_b_better", whole_beta_b_probability),
        formula_case((0, 0, 0, 5), (1e305, 1e-310), "prob_b_better", whole_beta_b_probability),
        formula_case((0, 0, 0, 20), (1e305, 1e-300), "prob_b_better", whole_beta_b_probability),
        formula_case((0, 0, 0, 3), (1e100, 1e-300), "prob_b_better", whole_beta_b_probability),
        # A's centre short of FAR_LOGIT, its upper bound past it or past the largest double: the same turn near ln aA.
        formula_case((0, 0, 0, 30), (1e17, 1e-307), "prob_b_better", whole_beta_b_probability),
        formula_case((0, 0, 0, 20), (1e12, 1e-307), "prob_b_better", whole_beta_b_probability),
        formula_case((0, 0, 0, 30), (1e8, 1e-306), "prob_b_better", whole_beta_b_probability),
        formula_case((0, 0, 0, 30), (1e50, 1e-250), "prob_b_better", whole_beta_b_probability),
        # Arms far apart below the ceiling: the integrand peaks at the product's logit, which no other break places.
        formula_case((1000000000, 1000000000, 0, 50), (50000, 1e-97), "prob_b_better", whole_beta_b_probability),
        formula_case((1000000000, 1000000000, 0, 50), (45000, 1e-97), "prob_b_better", whole_beta_b_probability),
        # The product's alpha past the largest double though each arm's is not: its logit centre from halves.
        formula_case((0, 0, 0, 50), (1e308, 1e-200), "prob_b_better", whole_beta_b_probability),
        formula_case((0, 0, 0, 20), (1e308, 1e-300), "prob_b_better", whole_beta_b_probability),
        # Large counts below the ceiling with both means rounding to 1, where no x break places the product's peak.
        formula_case((1e280, 1e280, 0, 5), (1e251, 1e-165), "prob_b_better", whole_beta_b_probability),
        formula_case((1e280, 1e280, 0, 25), (1e272, 1e-100), "prob_b_better", whole_beta_b_probability),
        formula_case((1e30, 1e30, 0, 10), (1e8, 1e-90), "prob_b_better", whole_beta_b_probability),
        # Concentrated arms, B just below A, past the ceiling's reach only through A's centre: main's breaks place them.
        formula_case((0, 0, 0, 1), (1.7e308, 2800), "prob_b_better", whole_beta_b_probability),
        formula_case((1e10, 1e10, 0, 1), (1.79e308, 1500), "prob_b_better", whole_beta_b_probability),
        # Large counts, A's β at or just past 1 and B far below: settled at the integrand's rounding, not halved on it.
        formula_case((1e10, 1e10, 0, 800), (1.79e308, one), "prob_b_better", wide_whole_beta_a_probability),
        formula_case((1e10, 1e10, 0, 800), (1.79e308, 1.00000000000001), "prob_b_better", whole_beta_b_probability),
        # A's β from `SMOOTH_SHAPE` past 100 and B far below: A's density by Stirling's form, whose exponent does not
        # round at β·ln α, so the quadrature is not halved on that rounding until its budget runs out.
        formula_case((1e10, 1e10, 0, 800), (1.79e308, 92), "prob_b_better", wide_whole_beta_a_probability),
        formula_case((1e10, 1e10, 0, 800), (1.79e308, 97), "prob_b_better", wide_whole_beta_a_probability),
        formula_case((1e10, 1e10, 0, 800), (1.79e308, 3), "prob_b_better", wide_whole_beta_a_probability),
        formula_case((1e10, 1e10, 0, 400), (1.79e308, 6), "prob_b_better", wide_whole_beta_a_probability),
        formula_case((1e10, 1e10, 0, 400), (1e300, 10), "prob_b_better", wide_whole_beta_a_probability),
        formula_case((1e10, 1e10, 0, 700), (1e300, 12), "prob_b_better", wide_whole_beta_a_probability),
        formula_case((1e10, 1e10, 0, 1202), (1.687e308, 100), "prob_b_better", wide_whole_beta_a_probability),
        formula_case((1e10, 1e10, 0, 1200), (1.79e308, 102), "prob_b_better", wide_whole_beta_a_probability),
        formula_case((1e10, 1e10, 0, 1300), (1.79e308, 110), "prob_b_better", wide_whole_beta_a_probability),
        formula_case((0, 40, 1e10, 1e10), (1.79e308, 30), "prob_b_better", whole_beta_b_probability),
        # B's upper tail itself rounds past QUADPACK's 50ε here and still spends the budget: the widest pieces go first.
        formula_case((1e10, 1e10, 0, 993), (1e300, 48), "prob_b_better", wide_whole_beta_a_probability),
        formula_case((1e10, 1e10, 0, 955), (1e300, 46), "prob_b_better", wide_whole_beta_a_probability),
        # A far narrower, where halving the widest piece first would land further off than depth first.
        formula_case((1e10, 1e10, 0, 1), (1e300, 7e7), "prob_b_better", next_beta_half_probability),
        formula_case((1e10, 1e10, 1e10, 1e10), (1.79e308, 4.6e8), "prob_b_better", equal_arms_half),
        formula_case((1e10, 1e10, 1e10, 1e10), (1e30, 1e8), "prob_b_better", equal_arms_half),
        formula_case((1e10, 1e10, 0, 1), (1e200, 4e7), "prob_b_better", next_beta_half_probability),
        # A narrower than a double's spacing at 1/2 beside a B its spread leaves near flat: bracketed, not integrated.
        formula_case((1e40, 2e40, 2, 6), (1.5, 1.5), "prob_b_better", half_point_a_probability),
    ]
    # Arms whose spread spans few doubles' spacings: a double places x only to a fraction of it.
    narrow = [
        formula_case((0, 0, 0, 0), (1e16, 1e16), "expected_loss", equal_arms_loss),
        formula_case((0, 0, 0, 0), (1e12, 1e308), "expected_loss", equal_arms_loss),
        formula_case((0, 0, 0, 0), (1e308, 1e12), "expected_loss", equal_arms_loss),
        formula_case((0, 0, 0, 0), (1e18, 1e18), "prob_b_better", equal_arms_half),
        formula_case((0, 0, 0, 0), (1e12, 1e308), "prob_b_better", equal_arms_half),
    ]
    for case in narrow:
        case["narrow"] = True
    # Deep tails the difference form still loses digits on, beside a B whose mean is near 1.
    deep_tails = [
        formula_case((0, 89, 17999, 17999), (one, one), "expected_loss", beta_one_loss),
        formula_case((0, 119, 5999, 6000), (one, one), "expected_loss", beta_one_loss),
    ]
    # Second shapes whose sum overflows though each arm's does not: the gamma limit, to the suite's agreement.
    deep_tails += [
        formula_case((200, 3e307, 0, 1.6e308), (1e-16, one), "prob_b_better", gamma_ratio_probability),
        formula_case((200, 3e307, 0, 1.6e308), (0.5, one), "prob_b_better", gamma_ratio_probability),
    ]
    for case in deep_tails:
        case["deepTail"] = True
    points = [
        point_case(0.25, 481, 113),
        point_case(0.3, 481, 113),
        point_case(0.5, 481, 113),
        point_case(0.05, 2.5, 4),
        point_case(0.2, 1, 1),
        point_case(0.4, 0.3, 0.2),
        point_case(1e-25, 1e-20, 1),
        gamma_point(9.5e-196, 100000, 1e200),
    ]
    OUT.write_text(json.dumps({"cases": formulas + narrow + deep_tails + points}, indent=1) + "\n")


if __name__ == "__main__":
    main()
