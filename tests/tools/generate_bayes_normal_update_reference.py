# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference posteriors for BAYES.NORMAL where its update's products overflow before the division (#312).

Each case's μn, κn, αn, βn and interval ends are worked in mpmath at 60 digits from the exact binary inputs: the data
mean and squared deviations exactly, then μn = (κ0·μ0 + n·x̄)/κn, βn = β0 + S/2 + κ0·n·(x̄ − μ0)²/(2κn), and the
half-width t·√(βn/(αn·κn)) with t inverted from the regularized incomplete beta at the exact level. A field past the
largest double prints as "#NUM!". Pasted into tests/engine/test_normalPosteriorUpdate.ts.
Regenerate with:  uv run -q --with mpmath python3 tests/tools/generate_bayes_normal_update_reference.py
"""

import mpmath as mp

mp.mp.dps = 60
MAX = 1.7976931348623157e308
NORMAL_DF = mp.mpf(10) ** 80

# name: (data, (μ0, κ0, α0, β0), level)
CASES = {
    "issue: κ0·μ0 overflows": ([1.0], (1e10, 1e300, 1.0, 1.0), 0.95),
    "issue: κ0·n·(x̄ − μ0)² overflows": ([1e10, 1e10], (0.0, 1e300, 1.0, 1.0), 0.95),
    "κ0·μ0 overflows below 0": ([1.0], (-1e10, 1e300, 1.0, 1.0), 0.9),
    "the sum κ0·μ0 + n·x̄ overflows": ([1e308], (1e308, 1.5, 1.0, 1.0), 0.95),
    "κ0 the largest double": ([1.0], (2.0, MAX, 1.0, 1.0), 0.95),
    "2κn overflows, finite before": ([1.0], (0.0, MAX, 1.0, 1.0), 0.95),
    "κ0·n overflows at x̄ = μ0": ([1.0, 1.0], (1.0, 1e308, 1.0, 1.0), 0.95),
    "no data, (x̄ − μ0)² overflows": ([], (1e200, 1.0, 1.0, 1.0), 0.95),
    "the gap x̄ − μ0 overflows, κ0 subnormal": ([1e308], (-1e308, 1e-320, 1.0, 1.0), 0.95),
    "the gap overflows, κ0/κn subnormal": ([5e307, 5e307, 5e307], (-1.7e308, 1e-310, 1.0, 1.0), 0.95),
    "the reference prior, (x̄ − μ0)² overflows": ([1e160, 1.000000000003e160], (0.0, 0.0, -0.5, 0.0), 0.95),
    "κ0 below 1, (x̄ − μ0)² overflows": ([1e200, 1e200], (0.0, 1e-200, 2.0, 3.0), 0.8),
    "the shift itself past the largest double": ([1e200, 1e200], (0.0, 0.25, 2.0, 3.0), 0.8),
    "α0 and β0 tiny, κ0·μ0 overflows": ([3.0], (1e100, 1e250, 1e-300, 1e-300), 0.95),
    "α0 and β0 huge, κ0·μ0 overflows": ([3.0], (1e100, 1e250, 1e300, 1e300), 0.95),
}


def t_isf(q, df):
    """The t with P(T > t) = q at df degrees of freedom, solved on ln t; past NORMAL_DF the normal's, nearer than 1/df."""
    if df > NORMAL_DF:
        return mp.sqrt(2) * mp.erfinv(1 - 2 * q)
    tail = lambda u: mp.log(mp.betainc(df / 2, mp.mpf(1) / 2, 0, df / (df + mp.exp(2 * u)), regularized=True) / 2) - mp.log(q)
    return mp.exp(mp.findroot(tail, max(-mp.log(q) / df, mp.mpf(1))))


def posterior(data, prior, level):
    mu0, kappa0, alpha0, beta0 = (mp.mpf(v) for v in prior)
    n = len(data)
    mean = mp.fsum(mp.mpf(v) for v in data) / n if n else mp.mpf(0)
    squares = mp.fsum((mp.mpf(v) - mean) ** 2 for v in data)
    kappa = kappa0 + n
    mu = (kappa0 * mu0 + n * mean) / kappa
    alpha = alpha0 + mp.mpf(n) / 2
    beta = beta0 + squares / 2 + kappa0 * n * (mean - mu0) ** 2 / (2 * kappa)
    half = t_isf((1 - mp.mpf(level)) / 2, 2 * alpha) * mp.sqrt(beta / (alpha * kappa))
    return [mu, kappa, alpha, beta, mu - half, mu + half]


def shown(value):
    return repr(float(value)) if abs(value) <= MAX else '"#NUM!"'


def listed(values):
    return "[" + ", ".join(repr(float(v)) for v in values) + "]"


def main():
    for name, (data, prior, level) in CASES.items():
        fields = ", ".join(shown(v) for v in posterior(data, prior, level))
        print(f'  ["{name}", {listed(data)}, {listed(prior)}, {level!r}, [{fields}]],')


if __name__ == "__main__":
    main()
