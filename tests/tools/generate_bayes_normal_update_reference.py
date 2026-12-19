# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference posteriors for BAYES.NORMAL where its update's products overflow before the division (#312).

Each case's μn, κn, αn, βn and interval ends are worked in mpmath at 60 digits from the exact binary inputs: the data
mean and squared deviations exactly, then μn = (κ0·μ0 + n·x̄)/κn, βn = β0 + S/2 + κ0·n·(x̄ − μ0)²/(2κn), and the
half-width t·√(βn/(αn·κn)) with t inverted from the regularized incomplete beta at the exact level. A field past the
largest double prints as "#NUM!". Pasted into tests/engine/test_normalPosteriorUpdate.ts.
Also prints, for BAND_CASES near the largest double, the exact βn's distance from it in units of its last place: the
test pins the engine's answer there as a snapshot, and checks the case lies inside its stated rounding band.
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

# name: (data, (μ0, κ0, α0, β0)); finite or #NUM! there follows the rebuilt shift's and the β sum's rounding.
BAND_CASES = {
    "κ0 ≤ 1, just below the largest double, answers #NUM!": ([5.105541152072283e154], (0.0, 0.16, 1.0, 1.0)),
    "κ0 > 1, below the largest double, answers #NUM!": ([2.6749158221504098e154], (0.0, 1.01, 1.0, 1.0)),
    "κ0 ≤ 1, past the rounding threshold, answers a row": ([1.9056075494240355e155], (0.0, 0.01, 1.0, 1.0)),
    "κ0 > 1, past the rounding threshold, answers a row": ([2.6619640401422935e154], (0.0, 1.03, 1.0, 1.0)),
    "a finite shift whose β sum answers #NUM! below the largest double": ([1.5e154], (0.0, 1.3, 1.0, 1.1618235696449242e308)),
    "the widest measured below, answers #NUM!": ([2.5694882688047358e154] * 4, (0.0, 0.630390910867136, 1.0, 1.0)),
    "the widest measured past, answers a row": ([7.50055333167683e154] * 2, (0.0, 0.045980657634790985, 1.0, 5.333636629789259e307)),
    "a formula's literals, past the threshold, answer a row": ([3.4131461998387e154], (0.0, 0.4464, 1.0, 1.0)),
    "a formula's literals, below the largest double, answer #NUM!": ([6.94404231926147e154] * 2, (0.0, 0.07745, 1.0, 1.0)),
    "a nonzero μ0, below the largest double, answers #NUM!": ([8.30416088489722e153], (-1.7210858291476e154, 1.23350355512269, 1.0, 1.0)),
    "a nonzero μ0, past the rounding threshold, answers a row": ([4.17706321748062e154], (-1.36615977322286e154, 0.132514923426854, 1.0, 1.0)),
}
ULP_OF_MAX = mp.mpf(2) ** 971


def t_isf(q, df):
    """The t with P(T > t) = q at df degrees of freedom, solved on ln t; past NORMAL_DF the normal's, within O(1/df) of it for a fixed level."""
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


def distance_from_max(data, prior):
    """βn minus the largest double, in units of its last place, from the exact update."""
    return (posterior(data, prior, 0.5)[3] - MAX) / ULP_OF_MAX


def main():
    for name, (data, prior, level) in CASES.items():
        fields = ", ".join(shown(v) for v in posterior(data, prior, level))
        print(f'  ["{name}", {listed(data)}, {listed(prior)}, {level!r}, [{fields}]],')
    print("// band cases: name, data, prior, βn's distance from the largest double in units of its last place")
    for name, (data, prior) in BAND_CASES.items():
        print(f'  ["{name}", {listed(data)}, {listed(prior)}, {float(distance_from_max(data, prior))!r}],')


if __name__ == "__main__":
    main()
