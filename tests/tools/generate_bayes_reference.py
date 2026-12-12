# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1"]
# ///
"""Reference answers for BAYES.BINOMIAL, BAYES.POISSON, BAYES.NORMAL and BAYES.ABTEST, from scipy 1.18.1.

Writes tests/engine/fixtures/bayes-reference.json, which tests/engine/test_bayes.ts compares the engine against:
- posteriors: the conjugate update, its credible interval's ends from scipy.stats beta, gamma and t
  (ppf for the lower end, isf for the upper); for the normal's reference prior the interval is also
  checked here to be scipy's one-sample t interval.
- A/B: P(B > A) and the expected loss E[max(pA − pB, 0)] by scipy.integrate.quad (the loss as a double
  integral), and the lift pB / pA − 1's interval by brentq on its distribution function, itself a quad;
  each lift interval is also checked here against a large Monte Carlo draw.
Regenerate with:  uv run tests/tools/generate_bayes_reference.py
"""

import json
import math
from pathlib import Path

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


def main():
    cases = [binomial_case(*c) for c in BINOMIALS]
    cases += [poisson_case(*c) for c in POISSONS]
    cases += [normal_case(*c) for c in NORMALS]
    cases += [case for c in ABTESTS for case in ab_cases(*c)]
    OUT.write_text(json.dumps({"scipy": "1.18.1", "cases": cases}, indent=2) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
