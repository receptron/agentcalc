# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "mpmath==1.3.0"]
# ///
"""Reference answers for BAYES.BINOMIAL, BAYES.POISSON, BAYES.NORMAL and BAYES.ABTEST, from scipy 1.18.1.

Writes tests/engine/fixtures/bayes-reference.json, which tests/engine/test_bayes.ts compares the engine against:
- posteriors: the conjugate update, its credible interval's ends from scipy.stats beta, gamma and t
  (ppf for the lower end, isf for the upper); for the normal's reference prior the interval is also
  checked here to be scipy's one-sample t interval.
- A/B: P(B > A) and the expected loss E[max(pA − pB, 0)] by scipy.integrate.quad (the loss as a double
  integral), and the lift pB / pA − 1's interval by brentq on its distribution function, itself a quad;
  each lift interval is also checked here against a large Monte Carlo draw.
- A/B with a shape below 1, whose density is singular at 0 or 1 and holds mass closer to it than a
  double resolves, or just above 1, whose density has a cusp there: the same three answers by
  mpmath's tanh-sinh quadrature at high precision (lift intervals again checked against a Monte
  Carlo draw).
- A/B where P(B > A) is within a few digits of 1: the same mpmath quadrature over the complement, held
  to four units in the last place.
- A/B with B's β = 1, whose CDF is x^m, so P(B > A) = 1 − E[A^m], a finite product: exact, by fractions.
- A/B with B = Beta(a + 1, b) beside A = Beta(a, b): P(B > A) = 1/2 + B(2a, 2b) / (a·B(a, b)²), by mpmath.
- A/B with A = Beta(a, b), B = Beta(a + n, b) near 1: a series in the CDF of 1 − A, averaged over 1 − B.
- A/B with A = Beta(a, 1), whose CDF is x^a: P(B > A) = E[B^a] = B(1 + 2a, n) / B(1 + a, n) for B = Beta(a + 1, n).
Regenerate with:  uv run tests/tools/generate_bayes_reference.py
"""

import json
from fractions import Fraction
import math
from pathlib import Path

import mpmath as mp
import numpy as np
from scipy import integrate, optimize, stats

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "bayes-reference.json"
QUAD = {"epsabs": 0, "epsrel": 1e-12, "limit": 1000}
MONTE_CARLO_DRAWS = 4_000_000
MONTE_CARLO_SLACK = 5e-3


def number(value):
    return float(value)


def tail(level):
    return (1 - level) / 2


def binomial_case(successes, trials, prior=None, level=None):
    a0, b0 = prior or (1, 1)
    a, b = a0 + successes, b0 + trials - successes
    lv = level or 0.95
    posterior = stats.beta(a, b)
    expected = [a, b, a / (a + b), posterior.ppf(tail(lv)), posterior.isf(tail(lv))]
    return {"formula": formula("BAYES.BINOMIAL", [successes, trials], prior, level), "expected": [number(v) for v in expected]}


def poisson_case(count, exposure, prior=None, level=None):
    shape0, rate0 = prior or (1, 0)
    shape, rate = shape0 + count, rate0 + exposure
    lv = level or 0.95
    posterior = stats.gamma(shape, scale=1 / rate)
    expected = [shape, rate, shape / rate, posterior.ppf(tail(lv)), posterior.isf(tail(lv))]
    return {"formula": formula("BAYES.POISSON", [count, exposure], prior, level), "expected": [number(v) for v in expected]}


def normal_case(data, prior=None, level=None):
    mu0, kappa0, alpha0, beta0 = prior or (0, 0, -0.5, 0)
    x = np.asarray(data, dtype=float)
    n, mean = len(x), float(np.mean(x))
    squares = float(np.sum((x - mean) ** 2))
    kappa, alpha = kappa0 + n, alpha0 + n / 2
    mu = (kappa0 * mu0 + n * mean) / kappa
    beta = beta0 + squares / 2 + kappa0 * n * (mean - mu0) ** 2 / (2 * kappa)
    lv = level or 0.95
    marginal = stats.t(2 * alpha, loc=mu, scale=math.sqrt(beta / (alpha * kappa)))
    lower, upper = marginal.ppf(tail(lv)), marginal.isf(tail(lv))
    if prior is None:
        classical = stats.t.interval(lv, n - 1, loc=mean, scale=stats.sem(x))
        assert np.allclose([lower, upper], classical, rtol=1e-12), (lower, upper, classical)
    rows = [[number(v)] for v in data]
    priors = [str(v) for v in prior] if prior else (["", "", "", ""] if level else [])
    args = ["A1:A%d" % n] + priors + ([str(level)] if level else [])
    return {"formula": "=BAYES.NORMAL(%s)" % ", ".join(args), "data": rows, "expected": [number(v) for v in [mu, kappa, alpha, beta, lower, upper]]}


def formula(name, counts, prior, level):
    args = [str(v) for v in counts]
    if prior or level:
        args += [str(v) for v in (prior or ("", ""))]
    if level:
        args.append(str(level))
    return "=%s(%s)" % (name, ", ".join(args))


def arms(sa, ta, sb, tb, prior):
    a0, b0 = prior or (1, 1)
    return stats.beta(a0 + sa, b0 + ta - sa), stats.beta(a0 + sb, b0 + tb - sb)


def points(*dists):
    inside = [d.mean() + k * d.std() for d in dists for k in (-12, -6, -3, -1, 0, 1, 3, 6, 12)]
    return sorted({p for p in inside if 0 < p < 1})


def prob_b_better(a, b):
    return integrate.quad(lambda x: a.pdf(x) * b.sf(x), 0, 1, points=points(a, b), **QUAD)[0]


def expected_loss(a, b):
    inner = lambda x: integrate.quad(lambda y: (x - y) * b.pdf(y), 0, x, points=[p for p in points(b) if p < x], **QUAD)[0]
    return integrate.quad(lambda x: a.pdf(x) * inner(x), 0, 1, points=points(a, b), **QUAD)[0]


def lift_quantile(a, b, p):
    def below(u):
        scale = math.exp(u)
        pts = sorted({q for q in points(a) + [m / scale for m in points(b)] if 0 < q < 1})
        if p < 0.5:
            return integrate.quad(lambda x: a.pdf(x) * b.cdf(min(1, scale * x)), 0, 1, points=pts, **QUAD)[0] - p
        return 1 - p - integrate.quad(lambda x: a.pdf(x) * b.sf(min(1, scale * x)), 0, 1, points=pts, **QUAD)[0]

    centre = math.log(b.mean() / a.mean())
    span = next(w for w in range(1, 60) if np.sign(below(centre - w)) != np.sign(below(centre + w)))
    return math.expm1(optimize.brentq(below, centre - span, centre + span, xtol=1e-14, rtol=4 * np.finfo(float).eps))


def lift_interval(a, b, level):
    lower, upper = lift_quantile(a, b, tail(level)), lift_quantile(a, b, 1 - tail(level))
    rng = np.random.default_rng(1591)
    lift = b.rvs(MONTE_CARLO_DRAWS, random_state=rng) / a.rvs(MONTE_CARLO_DRAWS, random_state=rng) - 1
    drawn = np.quantile(lift, [tail(level), 1 - tail(level)])
    assert np.allclose([lower, upper], drawn, rtol=MONTE_CARLO_SLACK, atol=MONTE_CARLO_SLACK), (lower, upper, drawn)
    return [lower, upper]


def ab_cases(sa, ta, sb, tb, prior=None, level=None):
    a, b = arms(sa, ta, sb, tb, prior)
    counts = [sa, ta, sb, tb]
    base = [str(v) for v in counts] + [str(v) for v in (prior or ("", ""))]
    tail_args = [str(level)] if level else []
    call = lambda part: "=BAYES.ABTEST(%s)" % ", ".join(base + ['"%s"' % part] + tail_args)
    return [
        {"formula": call("prob_b_better"), "expected": [number(prob_b_better(a, b))]},
        {"formula": call("expected_loss"), "expected": [number(expected_loss(a, b))]},
        {"formula": call("lift_interval"), "expected": [number(v) for v in lift_interval(a, b, level or 0.95)]},
    ]


MP_DIGITS = 60


def mp_arms(sa, ta, sb, tb, prior):
    a0, b0 = (mp.mpf(v) for v in prior)
    return (a0 + sa, b0 + ta - sa), (a0 + sb, b0 + tb - sb)


def mp_ends(t):
    """x and 1 − x at t = logit(x), each computed directly so neither is lost next to the other."""
    return 1 / (1 + mp.exp(-t)), 1 / (1 + mp.exp(t))


def mp_cdf(x, complement, shape):
    alpha, beta = shape
    return mp.betainc(alpha, beta, 0, x, regularized=True) if x < 0.5 else 1 - mp.betainc(beta, alpha, 0, complement, regularized=True)


def mp_sf(x, complement, shape):
    alpha, beta = shape
    return mp.betainc(beta, alpha, 0, complement, regularized=True) if complement < 0.5 else 1 - mp.betainc(alpha, beta, 0, x, regularized=True)


def over_logit(shape, g, kinks=()):
    """∫ f(x) g(x, 1 − x) dx as ∫ x^α (1 − x)^β / B(α, β) · g dt over t = logit(x), free of the endpoint singularities;
    `kinks` are the t where g is not smooth, made breaks of the quadrature."""
    alpha, beta = shape
    centre = mp.log(alpha / beta)
    weight = lambda t: (lambda x, c: x**alpha * c**beta / mp.beta(alpha, beta) * g(x, c))(*mp_ends(t))
    return mp.quad(weight, [-mp.inf, *sorted({centre, *kinks}), mp.inf])


def mp_lift_quantile(a, b, p):
    def below(u):
        scale = mp.exp(u)
        kinks = [-mp.log(scale - 1)] if scale > 1 else []
        return over_logit(a, lambda x, c: mp_cdf(scale * x, 1 - scale * x, b) if scale * x < 1 else 1, kinks) - p

    centre = mp.log((b[0] / sum(b)) / (a[0] / sum(a)))
    span = next(w for w in range(1, 200) if mp.sign(below(centre - w)) != mp.sign(below(centre + w)))
    return mp.expm1(mp.findroot(below, (centre - span, centre + span), solver="anderson"))


def mp_ab_cases(sa, ta, sb, tb, prior, with_lift):
    mp.mp.dps = MP_DIGITS
    a, b = mp_arms(sa, ta, sb, tb, prior)
    raised = (b[0] + 1, b[1])
    prob = over_logit(a, lambda x, c: mp_sf(x, c, b))
    loss = over_logit(a, lambda x, c: x * mp_cdf(x, c, b) - b[0] / sum(b) * mp_cdf(x, c, raised))
    if a == b:
        assert abs(prob - mp.mpf(1) / 2) < mp.mpf(10) ** -30, prob
        gini = over_logit(a, lambda x, c: mp_cdf(x, c, a) * mp_sf(x, c, a) * (mp.beta(*a) / (x ** (a[0] - 1) * c ** (a[1] - 1))))
        assert abs(loss - gini) < mp.mpf(10) ** -25, (loss, gini)
    call = lambda part: "=BAYES.ABTEST(%s)" % ", ".join([str(v) for v in (sa, ta, sb, tb, *prior)] + ['"%s"' % part])
    cases = [{"formula": call("prob_b_better"), "expected": [float(prob)]}, {"formula": call("expected_loss"), "expected": [float(loss)]}]
    if with_lift:
        ends = [float(mp_lift_quantile(a, b, mp.mpf(q))) for q in (tail(0.95), 1 - tail(0.95))]
        if a == b:
            assert math.isclose(math.log1p(ends[0]), -math.log1p(ends[1]), rel_tol=1e-12), ends
        draws = [stats.beta(*map(float, shape)).rvs(MONTE_CARLO_DRAWS, random_state=np.random.default_rng(seed)) for shape, seed in ((b, 1591), (a, 1592))]
        drawn = np.quantile(draws[0] / draws[1] - 1, [tail(0.95), 1 - tail(0.95)])
        assert np.allclose(np.log1p(ends), np.log1p(drawn), rtol=MONTE_CARLO_SLACK, atol=MONTE_CARLO_SLACK), (ends, drawn)
        cases.append({"formula": call("lift_interval"), "expected": ends})
    return cases


def mp_near_one_case(sa, ta, sb, tb, prior):
    """P(pB > pA) within a few digits of 1, held to four units in the last place."""
    mp.mp.dps = MP_DIGITS
    a, b = mp_arms(sa, ta, sb, tb, prior)
    prob = 1 - over_logit(a, lambda x, c: mp_cdf(x, c, b))
    call = "=BAYES.ABTEST(%s)" % ", ".join(repr(v) for v in (sa, ta, sb, tb, *prior))
    value = float(prob)
    return {"formula": call, "expected": [value], "tolerance": NEAR_ONE_ULPS * math.ulp(value) / value}


def closed_form_case(n, k, m):
    """A = Beta(n, k), B = Beta(m, 1) from the prior (n, 1) and k − 1 failures of A, none of B: B's CDF is x^m, so
    P(pB > pA) = 1 − E[A^m] = 1 − Π_{i<k} (n + i) / (n + m + i), exactly. Large shapes, integrated over x."""
    complement = Fraction(1)
    for i in range(k):
        complement *= Fraction(n + i, n + m + i)
    call = "=BAYES.ABTEST(0, %d, 0, 0, %d, 1)" % (k - 1, n)
    assert n == m, "the prior's a is both arms' α"
    return {"formula": call, "expected": [float(1 - complement)]}


def shifted_case(a, b):
    """A = Beta(a, b) from the prior alone, B = Beta(a + 1, b) after one success in one trial. Integrating the incomplete
    beta's recurrence gives P(pB > pA) = 1/2 + B(2a, 2b) / (a·B(a, b)²). A tiny a beside a huge b."""
    mp.mp.dps = MP_DIGITS
    a, b = mp.mpf(a), mp.mpf(b)
    log_ratio = mp.loggamma(2 * a) + mp.loggamma(2 * b) - mp.loggamma(2 * a + 2 * b) - mp.log(a) - 2 * (mp.loggamma(a) + mp.loggamma(b) - mp.loggamma(a + b))
    value = float(mp.mpf(1) / 2 + mp.exp(log_ratio))
    return {"formula": "=BAYES.ABTEST(0, 0, 1, 1, %s, %s)" % (repr(float(a)), repr(float(b))), "expected": [value]}


def moment_case(a, n):
    """A = Beta(a, 1) from the prior alone, B = Beta(a + 1, n) after one success in n trials. A's CDF is x^a, so
    P(pB > pA) = E[B^a] = B(1 + 2a, n) / B(1 + a, n). A tiny a beside a huge n."""
    mp.mp.dps = MP_DIGITS
    a, n = mp.mpf(a), mp.mpf(n)
    value = float(mp.exp(mp.loggamma(1 + 2 * a) - mp.loggamma(1 + 2 * a + n) - mp.loggamma(1 + a) + mp.loggamma(1 + a + n)))
    return {"formula": "=BAYES.ABTEST(0, 0, 1, %s, %s, 1)" % (repr(float(n)), repr(float(a))), "expected": [value]}


def series_case(a, b, n):
    """A = Beta(a, b) from the prior alone, B = Beta(a + n, b) after n successes in n trials, near 1 with B's beta not
    tiny. Expanding (1 - t)^(a - 1) in the CDF of 1 - A and averaging over 1 - B gives
    P(pB > pA) = 1 - sum_j (1 - a)_j B(2b + j, c) / ((b + j) j! B(a, b) B(b, c)), c = n + a; the terms fall fast here."""
    mp.mp.dps = MP_DIGITS
    a, b, c = mp.mpf(a), mp.mpf(b), mp.mpf(n) + mp.mpf(a)
    tail = mp.fsum(
        mp.rf(1 - a, j) * mp.beta(2 * b + j, c) / ((b + j) * mp.factorial(j) * mp.beta(a, b) * mp.beta(b, c))
        for j in range(SERIES_TERMS)
    )
    value = float(1 - tail)
    formula = "=BAYES.ABTEST(0, 0, %s, %s, %s, %s)" % (n, n, repr(float(a)), repr(float(b)))
    return {"formula": formula, "expected": [value], "tolerance": NEAR_ONE_ULPS * math.ulp(value) / value}


BINOMIALS = [(12, 40), (0, 10), (10, 10), (3, 7, (2, 8), 0.9), (480, 1000, (0.5, 0.5)), (7, 9, (1, 1), 0.5), (25000, 100000, (3.5, 1.25), 0.99)]
POISSONS = [(37, 12), (0, 3), (4, 0.5, (2, 1), 0.9), (12000, 300, (0.5, 0.1)), (1, 2, (1, 1), 0.99)]
NORMAL_RNG = np.random.default_rng(91)
NORMALS = [
    ([1.2, 2.3, 1.9, 3.1, 2.2], None, None),
    ([1.2, 2.3, 1.9, 3.1, 2.2], (2, 1, 2, 3), 0.9),
    ([4.0, 6.0], None, 0.8),
    (list(np.round(NORMAL_RNG.normal(100, 15, 40), 6)), None, None),
    (list(np.round(NORMAL_RNG.normal(-3, 0.01, 25), 8)), (-2.9, 0.5, 1.5, 0.002), 0.99),
    ([10.0], (9, 2, 3, 4), None),
]
ABTESTS = [
    (120, 1000, 145, 1000),
    (3, 20, 8, 25, (1, 1), 0.9),
    (0, 50, 1, 50),
    (40, 100, 38, 100, (0.5, 0.5)),
    (12000, 100000, 12300, 100000),
    (5, 8, 2, 9, (2.5, 1.5), 0.8),
]

SINGULAR_ABTESTS = [
    (0, 0, 0, 0, (0.02, 0.02), False),
    (0, 0, 0, 0, (0.3, 0.2), True),
    (1, 3, 0, 2, (0.3, 0.2), True),
    (0, 0, 1, 1, (0.5, 0.5), True),
    (0, 1, 1, 1, (2, 0.3), True),
    (4, 5, 794, 800, (0.2, 0.2), True),
]

# In these cases a tiny β for B (beside A's larger α) puts P(pB > pA) within a few digits of 1; there the answer is held to four units in the last place.
NEAR_ONE_ULPS = 4
# Both arms' α is the prior's a, here 1E9: A's density is a sharp peak, integrated over x.
CLOSED_FORM_ABTESTS = [(10**9, 3, 10**9)]
SHIFTED_ABTESTS = [(2**-10, 1e15)]
MOMENT_ABTESTS = [(2**-16, 1e15)]

NEAR_ONE_ABTESTS = [
    (0, 2, 2, 2, (100.5, 1e-9)),
    (0, 1, 1, 1, (1.5, 1e-14)),
]
# Near 1 with B's beta small but outside the complement's permit: the upper integral must keep its digits.
KEPT_UPPER_ABTESTS = [(0, 1, 1, 1, (5.5, 2**-13)), (1, 2, 0, 0, (164 * 2**-50, 2**-50))]
SERIES_ABTESTS = [(0.5, 0.75, 100000000)]
SERIES_TERMS = 40


def main():
    cases = [binomial_case(*c) for c in BINOMIALS]
    cases += [poisson_case(*c) for c in POISSONS]
    cases += [normal_case(*c) for c in NORMALS]
    cases += [case for c in ABTESTS for case in ab_cases(*c)]
    cases += [case for c in SINGULAR_ABTESTS for case in mp_ab_cases(*c)]
    cases += [mp_near_one_case(*c) for c in NEAR_ONE_ABTESTS]
    cases += [closed_form_case(*c) for c in CLOSED_FORM_ABTESTS]
    cases += [shifted_case(*c) for c in SHIFTED_ABTESTS]
    cases += [moment_case(*c) for c in MOMENT_ABTESTS]
    cases += [mp_near_one_case(*c) for c in KEPT_UPPER_ABTESTS]
    cases += [series_case(*c) for c in SERIES_ABTESTS]
    OUT.write_text(json.dumps({"scipy": "1.18.1", "mpmath": "1.3.0", "cases": cases}, indent=2) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
