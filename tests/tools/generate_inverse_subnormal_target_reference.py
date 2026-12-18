# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for the inverse distributions at a subnormal target probability.

Prints, for each formula, repr(float(answer)): the shortest literal that reads back as the double, which
tests/engine/test_inverseSubnormalTarget.ts pins. Each continuous inverse is found by bisecting the 400-bit
cumulative (or upper tail) in log space against the target taken exactly as the double it is; BINOM.INV is the
smallest count whose exact cumulative reaches the target. Each input is the double the formula parser reads, which
keeps 15 significant digits.
Regenerate with:  uv run tests/tools/generate_inverse_subnormal_target_reference.py
"""

from mpmath import mp, mpf, beta, betainc, cot, erfc, exp, gammainc, inf, log, log1p, pi, quad, sqrt

mp.prec = 400
# The bisection stops once the bracket is this many bits narrower than its top, far below a double's 53.
BRACKET_BITS = 80
# Past this shape mpmath's betainc does not converge; the integral is taken by quadrature instead.
QUADRATURE_SHAPE = 10**4
# The integrand falls by e for each 1 / slope below x; past this many of them the rest is below 400 bits.
QUADRATURE_REACH = 400


def beta_by_quadrature(x, a, b):
    """I_x(a, b) as the integral of t^(a−1) (1−t)^(b−1) / B(a, b) over [0, x], for x below the mean: the integrand
    rises steeply to x, so it is integrated in units u of its log-slope there, t = x − u / slope, as density(x) / slope
    times the integral of density(t) / density(x), which is 1 at u = 0. quad's stopping error is absolute, so the
    integrand is kept of order one. From the mean on it answers ½, above every target here, which is all a bisection
    for one asks of it."""
    slope = (a - 1) / x - (b - 1) / (1 - x)
    if slope <= 0:
        return mpf(1) / 2
    log_density = lambda t: (a - 1) * log(t) + (b - 1) * log(1 - t) - log(beta(a, b))
    at_x = log_density(x)
    relative = lambda u: exp(log_density(x - u / slope) - at_x)
    reach = min(mpf(QUADRATURE_REACH), slope * x)
    points = [mpf(0)] + [mpf(k) for k in (1, 3, 10, 30, 100) if k < reach] + [reach]
    return exp(at_x) / slope * quad(relative, points)


def lower_beta(x, a, b):
    if min(a, b) > QUADRATURE_SHAPE:
        return beta_by_quadrature(mpf(x), mpf(a), mpf(b))
    return betainc(a, b, 0, x, regularized=True)


def upper_beta(x, a, b):
    return betainc(a, b, x, 1, regularized=True)


def lower_gamma(x, a):
    return gammainc(a, 0, x, regularized=True)


def upper_gamma(x, a):
    return gammainc(a, x, inf, regularized=True)


def parsed(x):
    """The double a formula reads for the literal written as repr(x): its 15 significant digits."""
    return float(f"{x:.15g}")


def bisect(rises, low, high):
    """The x in [low, high] where `rises(x)`, increasing, crosses 0: geometric steps while the bracket spans binades."""
    low, high = mpf(low), mpf(high)
    while high - low > high * mpf(2) ** -BRACKET_BITS:
        middle = sqrt(low * high) if low > 0 and high / low > 4 else (low + high) / 2
        if rises(middle) < 0:
            low = middle
        else:
            high = middle
    return (low + high) / 2


def inverse_lower(tail, target, low, high):
    return bisect(lambda x: log(tail(x)) - log(mpf(target)), low, high)


def inverse_upper(tail, target, low, high):
    return bisect(lambda x: log(mpf(target)) - log(tail(x)), low, high)


def beta_inv(p, a, b):
    return inverse_lower(lambda x: lower_beta(x, a, b), p, mpf(2) ** -2000, 1)


def gamma_inv(p, shape, scale):
    # A target this small has its root below the mean, where mpmath's series converges.
    return scale * inverse_lower(lambda x: lower_gamma(x, shape), p, mpf(2) ** -2000, shape)


def chisq_inv(p, df):
    return 2 * gamma_inv(p, mpf(df) / 2, 1)


def chisq_inv_rt(q, df):
    return 2 * inverse_upper(lambda x: upper_gamma(x, mpf(df) / 2), q, mpf(df) / 2, 4 * df + 4000)


def f_inv(p, d1, d2):
    # P(F ≤ x) = I_u(d1/2, d2/2), u = d1·x / (d1·x + d2).
    u = inverse_lower(lambda u: lower_beta(u, mpf(d1) / 2, mpf(d2) / 2), p, mpf(2) ** -3000, mpf(1) / 2)
    return d2 * u / (d1 * (1 - u))


def f_inv_rt(q, d1, d2):
    # P(F > x) = I_w(d2/2, d1/2), w = d2 / (d1·x + d2), which falls as x grows.
    w = inverse_lower(lambda w: lower_beta(w, mpf(d2) / 2, mpf(d1) / 2), q, mpf(2) ** -3000, 1 - mpf(2) ** -60)
    return d2 * (1 - w) / (d1 * w)


def t_upper_quantile(q, df):
    # P(T > t) = ½ I_w(ν/2, ½), w = ν / (ν + t²).
    w = inverse_lower(lambda w: lower_beta(w, mpf(df) / 2, mpf(1) / 2) / 2, q, mpf(2) ** -3000, 1 - mpf(2) ** -60)
    return sqrt(df * (1 - w) / w)


def posterior_upper(kappa, alpha, beta, level):
    """BAYES.NORMAL's upper end with no data, from the doubles it reads: 2α degrees of freedom, as the engine forms them."""
    return t_upper_quantile((1 - mpf(level)) / 2, mpf(2 * alpha)) * sqrt(mpf(beta) / (mpf(alpha) * mpf(kappa)))


def t_large_df_upper_quantile(q, df):
    """The t whose upper tail by the large-ν form the engine takes from 1E8 up (Abramowitz & Stegun 26.7.8), the
    normal tail at t(1 − 1/4ν) / √(1 + t²/2ν), is q."""
    z = inverse_upper(lambda z: erfc(z / sqrt(2)) / 2, q, 0, 100)
    shrink = 1 - 1 / (4 * mpf(df))
    return z / sqrt(shrink**2 - z**2 / (2 * mpf(df)))


def binom_inv(trials, p, alpha):
    """The smallest s with P(S ≤ s) = I_(1−p)(n − s, s + 1) ≥ alpha, by halving 0..n."""
    low, high = 0, trials
    while low < high:
        middle = (low + high) // 2
        if lower_beta(1 - mpf(p), trials - middle, middle + 1) >= mpf(alpha):
            high = middle
        else:
            low = middle + 1
    return high


SMALLEST = 5e-324
CASES = [
    ("=BINOM.INV(64,0.9999912157575701,5E-324)", lambda: binom_inv(64, parsed(0.9999912157575701), SMALLEST)),
    ("=BINOM.INV(2000,0.5,1E-320)", lambda: binom_inv(2000, 0.5, 1e-320)),
    ("=BETA.INV(5E-324,1,5E-324)", lambda: beta_inv(SMALLEST, 1, SMALLEST)),
    ("=BETA.INV(1E-320,2,0.5)", lambda: beta_inv(1e-320, 2, 0.5)),
    ("=BETA.INV(5E-324,2,200)", lambda: beta_inv(SMALLEST, 2, 200)),
    ("=BETA.INV(5E-324,1E6,1E6)", lambda: beta_inv(SMALLEST, 10**6, 10**6)),
    ("=GAMMA.INV(1E-315,2,3)", lambda: gamma_inv(1e-315, 2, 3)),
    ("=GAMMA.INV(5E-324,1E7,1)", lambda: gamma_inv(SMALLEST, 10**7, 1)),
    ("=CHISQ.INV(5E-324,4000)", lambda: chisq_inv(SMALLEST, 4000)),
    ("=CHISQ.INV.RT(5E-324,3)", lambda: chisq_inv_rt(SMALLEST, 3)),
    ("=CHISQ.INV.RT(2E-320,4000)", lambda: chisq_inv_rt(2e-320, 4000)),
    ("=F.INV(5E-324,10,4)", lambda: f_inv(SMALLEST, 10, 4)),
    ("=F.INV.RT(5E-324,2,3)", lambda: f_inv_rt(SMALLEST, 2, 3)),
    ("=F.INV.RT(5E-324,2E6,2E6)", lambda: f_inv_rt(SMALLEST, 2 * 10**6, 2 * 10**6)),
    ("=T.INV(5E-324,3)", lambda: -t_upper_quantile(SMALLEST, 3)),
    ("=T.INV.2T(5E-324,3)", lambda: t_upper_quantile(mpf(SMALLEST) / 2, 3)),
    # Past the large-df switch the engine uses an approximation; this pins that approximation, not the exact t quantile.
    ("=T.INV(5E-324,1E9)", lambda: -t_large_df_upper_quantile(SMALLEST, 10**9)),
    # CONFIDENCE.T(alpha, sd, n) is T.INV.2T(alpha, n − 1) · sd / √n.
    ("=CONFIDENCE.T(5E-324,1,4)", lambda: t_upper_quantile(mpf(SMALLEST) / 2, 3) / 2),
    # At n = 2 the critical value is Cauchy's, cot(πα/2), and sd times it passes the largest double.
    ("=CONFIDENCE.T(5E-309,1.5,2)", lambda: cot(pi * mpf(parsed(5e-309)) / 2) * mpf(1.5) / sqrt(2)),
    ("=CONFIDENCE.T(7.082630066517E-309,2,2)", lambda: cot(pi * mpf(parsed(7.082630066517e-309)) / 2) * 2 / sqrt(2)),
    # Cauchy: P(|T| > t) = p at t = cot(πp/2), near the largest double here.
    ("=T.INV.2T(5E-309,1)", lambda: cot(pi * mpf(5e-309) / 2)),
    ("=T.INV(2.5E-309,1)", lambda: -cot(pi * mpf(2.5e-309))),
    # d1·x overflows on the way to this root, which sits near the largest double.
    ("=F.INV.RT(2.5808940873338433E-308,12,2)", lambda: f_inv_rt(mpf(parsed(2.5808940873338433e-308)), 12, 2)),
    # Exponential: −scale · ln(1 − p), a root whose bracket's ends sum past the largest double.
    ("=GAMMA.INV(0.8,1,8E307)", lambda: -mpf(8e307) * log1p(-mpf(0.8))),
    # The posterior's interval at level L is its t critical value times √(β/(ακ)) (no data: the prior itself), the
    # tail (1 − L)/2 taken in mpmath from the level: rounded in doubles it is a tail whose root is a double, where the
    # true root is far past the largest double.
    ('=INDEX(BAYES.NORMAL({"x"},0,1,7.5875E-20,7.5875E-120,1.2E-16),1,6)', lambda: posterior_upper(1, 7.5875e-20, 7.5875e-120, 1.2e-16)),
    ('=INDEX(BAYES.NORMAL({"x"},0,1,7.5875E-20,7.5875E-120,1E-16),1,6)', lambda: posterior_upper(1, 7.5875e-20, 7.5875e-120, 1e-16)),
    # A root that is a double, at degrees of freedom where the tail is its far asymptote to a double; scale 1.
    ('=INDEX(BAYES.NORMAL({"x"},0,1,1.2E-17,1.2E-17,6E-15),1,6)', lambda: posterior_upper(1, 1.2e-17, 1.2e-17, 6e-15)),
]

# The upper-tail quantiles no Excel name reaches with a subnormal target, as (name, arguments, answer).
UPPER_CASES = [
    ("gammaUpperQuantile", "Number.MIN_VALUE, 1, 1", lambda: inverse_upper(lambda x: upper_gamma(x, 1), SMALLEST, 1, 2000)),
    # P(X > x) = 1 − x^a for the beta(a, 1), so x = (1 − q)^(1/a), through log1p as 1 − q rounds to 1 at 400 bits.
    ("betaUpperQuantile", "Number.MIN_VALUE, 2 * Number.MIN_VALUE, 1", lambda: exp(log1p(-mpf(SMALLEST)) / (2 * mpf(SMALLEST)))),
]

# A t critical value past the largest double times a scale, as (name, answer). df = 1 is Cauchy: P(|T| > t) = p at
# t = cot(πp/2). A supplied tail (CONFIDENCE.T's and the predictions' alpha) is exact; a supplied level is the
# posterior's, whose tail (1 − level)/2 is taken here in mpmath from the level, as the engine solves its central mass
# level/2 and takes the far tail's log with log1p, never a rounded (1 − level)/2.
CAUCHY_TWO_TAIL = lambda p: cot(pi * mpf(p) / 2)
# OLS on x = 1, 2, 3 and y = 0, 0.1, 0 at x = 2: the fit is the mean, one residual degree of freedom, and the
# mean's and an observation's standard errors are √(s²/3) and √(4s²/3).
OLS_RESIDUAL_SQUARES = sum((mpf(y) - sum(mpf(v) for v in (0, 0.1, 0)) / 3) ** 2 for y in (0, 0.1, 0))
REACH_CASES = [
    ("=CONFIDENCE.T(2E-309,0.5,2)", lambda: CAUCHY_TWO_TAIL(2e-309) * mpf(0.5) / sqrt(2)),
    ("OLS.PREDICT mean reach", lambda: CAUCHY_TWO_TAIL(2e-309) * sqrt(OLS_RESIDUAL_SQUARES / 3)),
    ("OLS.PREDICT observation reach", lambda: CAUCHY_TWO_TAIL(2e-309) * sqrt(4 * OLS_RESIDUAL_SQUARES / 3)),
    ("QUANTREG.PREDICT reach, error √0.01", lambda: CAUCHY_TWO_TAIL(2e-309) * sqrt(mpf(0.01))),
    # 2αn = 0.004 degrees of freedom at a 0.95 level (its tail (1 − 0.95) / 2 as a double), scale √(βn / (αn κn)).
    ("normalPosterior reach", lambda: t_upper_quantile((1 - mpf(0.95)) / 2, mpf(0.002) * 2) * sqrt(mpf(2e-103) / mpf(0.002))),
    # 2αn = 1.2E-16 degrees of freedom, where a difference of large logs divided by ν would lose every digit.
    ("normalPosterior reach at 1.2E-16 degrees of freedom", lambda: t_upper_quantile((1 - mpf(1e-13)) / 2, mpf(6e-17) * 2) * sqrt(mpf(6e-217) / mpf(6e-17))),
]


# P(X ≤ 0) for X ~ Binomial(n, p) is (1 − p)^n: its scaled front's numerator is past the largest double.
SCALED_CDF_CASES = [("binomialCdf(0, 1E308, 1E-307)", lambda: exp(mpf(1e308) * log1p(-mpf(1e-307))))]


def main() -> None:
    for formula, answer in CASES:
        print(f'  ["{formula}", {float(answer())!r}],')
    for name, arguments, answer in UPPER_CASES:
        print(f"  {name}({arguments}): {float(answer())!r}")
    for name, answer in REACH_CASES + SCALED_CDF_CASES:
        print(f"  {name}: {float(answer())!r}")


if __name__ == "__main__":
    main()
