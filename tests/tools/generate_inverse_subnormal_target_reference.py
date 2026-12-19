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
The VAR.PARAM and CVAR rows, which tests/engine/test_normalShortfall.ts and tests/engine/test_lossTail.ts pin, are the
normal fit's quantile and shortfall through erfinv at the exact tail 1 − confidence, at EXACT_TAIL_PREC bits.
Regenerate with:  uv run tests/tools/generate_inverse_subnormal_target_reference.py
"""

import json
from fractions import Fraction

from mpmath import mp, mpf, beta, betainc, cot, erfc, erfinv, exp, gammainc, inf, log, log1p, pi, quad, sqrt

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


def t_large_df_upper_quantile(q, df):
    """The t whose upper tail by the large-ν form the engine takes from 1E8 up (Abramowitz & Stegun 26.7.8), the
    normal tail at t(1 − 1/4ν) / √(1 + t²/2ν), is q."""
    z = inverse_upper(lambda z: erfc(z / sqrt(2)) / 2, q, 0, 100)
    shrink = 1 - 1 / (4 * mpf(df))
    return z / sqrt(shrink**2 - z**2 / (2 * mpf(df)))


def normal_upper_quantile(q):
    return inverse_upper(lambda z: erfc(z / sqrt(2)) / 2, q, 0, 100)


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
    # CONFIDENCE.NORM(alpha, sd, n) is z · sd / √n with P(Z > z) = alpha / 2, the half taken exactly.
    ("=CONFIDENCE.NORM(5E-324,1,4)", lambda: normal_upper_quantile(mpf(SMALLEST) / 2) / 2),
    ("=CONFIDENCE.NORM(3E-323,1,1)", lambda: normal_upper_quantile(mpf(parsed(3e-323)) / 2)),
    ("=CONFIDENCE.NORM(2.5E-323,1,1)", lambda: normal_upper_quantile(mpf(parsed(2.5e-323)) / 2)),
    # Three units halve upward to two, so the half unit lost is negative.
    ("=CONFIDENCE.NORM(1.5E-323,1,1)", lambda: normal_upper_quantile(mpf(parsed(1.5e-323)) / 2)),
    ("=CONFIDENCE.NORM(0.05,1E308,100)", lambda: normal_upper_quantile(mpf(0.05) / 2) * mpf(1e308) / 10),
    # sd times z passes the largest double from about 9.17E307 up; below it the product is kept.
    ("=CONFIDENCE.NORM(0.05,9.1E307,4)", lambda: normal_upper_quantile(mpf(0.05) / 2) * mpf(9.1e307) / 2),
    ("=CONFIDENCE.NORM(0.05,9.2E307,4)", lambda: normal_upper_quantile(mpf(0.05) / 2) * mpf(9.2e307) / 2),
    # Cauchy: P(|T| > t) = p at t = cot(πp/2), near the largest double here.
    ("=T.INV.2T(5E-309,1)", lambda: cot(pi * mpf(5e-309) / 2)),
    ("=T.INV(2.5E-309,1)", lambda: -cot(pi * mpf(2.5e-309))),
    # d1·x overflows on the way to this root, which sits near the largest double.
    ("=F.INV.RT(2.5808940873338433E-308,12,2)", lambda: f_inv_rt(mpf(parsed(2.5808940873338433e-308)), 12, 2)),
    # Exponential: −scale · ln(1 − p), a root whose bracket's ends sum past the largest double.
    ("=GAMMA.INV(0.8,1,8E307)", lambda: -mpf(8e307) * log1p(-mpf(0.8))),
    # NORM.INV and DIST's norm "ppf" are mean + sd · z, sd · z past the largest double and the sum back below it.
    ("=NORM.INV(0.01,1E308,1E308)", lambda: mpf(1e308) - mpf(1e308) * normal_upper_quantile(mpf(0.01))),
    ("=NORM.INV(0.99,-1E308,1E308)", lambda: -mpf(1e308) + mpf(1e308) * normal_upper_quantile(1 - mpf(0.99))),
    ('=DIST("norm",0.01,{1E308,1E308},"ppf")', lambda: mpf(1e308) - mpf(1e308) * normal_upper_quantile(mpf(0.01))),
    # sd · z(0.99) passes the largest double between these two sds.
    ("=NORM.INV(0.99,-1E300,7.72753359427600E307)", lambda: -mpf(1e300) + mpf(7.727533594276e307) * normal_upper_quantile(1 - mpf(0.99))),
    ("=NORM.INV(0.99,-1E300,7.72753359427601E307)", lambda: -mpf(1e300) + mpf(7.72753359427601e307) * normal_upper_quantile(1 - mpf(0.99))),
    # truncnorm's "ppf" at q = 1, its z the exact bound b: a location that cancels all but the product's last bits.
    ('=DIST("truncnorm",1,{0,1.996,-1.79769313486231E308,9.00647863157473E307},"ppf")', lambda: mpf(-1.79769313486231e308) + mpf(9.00647863157473e307) * mpf(1.996)),
]

# mpmath references for mean + sd · z within a few units of the largest double (inf: past it), which
# test_locationPlusScaled.ts pins. truncnorm's "ppf" at q = 1 is loc + scale · b, its z exact; NORM.INV's z is the
# double nearest the quantile, so its pair matches too.
LOCATION_SCALE_EDGE_CASES = [
    ("=NORM.INV(0.03,1E308,1.4875067220227E308)", lambda: mpf(1e308) - mpf(1.4875067220227e308) * normal_upper_quantile(mpf(0.03))),
    ("=NORM.INV(0.05,1E308,1.7008766549322E308)", lambda: mpf(1e308) - mpf(1.7008766549322e308) * normal_upper_quantile(mpf(0.05))),
    ('=DIST("truncnorm",1,{0,1.5,-5.45686513768416E305,1.2021E308},"ppf")', lambda: mpf(-5.45686513768416e305) + mpf(1.2021e308) * mpf(1.5)),
    ('=DIST("truncnorm",1,{0,1.91,-1.12306865137684E307,1E308},"ppf")', lambda: mpf(-1.12306865137684e307) + mpf(1e308) * mpf(1.91)),
]

def normal_fit(values):
    """The returns' mean and sample standard deviation, exactly: the mean as a Fraction of the binary inputs first, as
    returns near the largest double that cancel need more bits than mp.prec to keep a small one."""
    exact_mean = sum(Fraction(v) for v in values) / len(values)
    mean = mpf(exact_mean.numerator) / exact_mean.denominator
    returns = [mpf(v) for v in values]
    return mean, sqrt(sum((r - mean) ** 2 for r in returns) / (len(returns) - 1))


def fitted_tail(confidence):
    """α = 1 − confidence, exactly: below ½ the double 1 − confidence would drop a small confidence's digits."""
    return 1 - mpf(confidence)


def normal_quantile(tail):
    """Φ⁻¹(tail), signed, on either side of ½."""
    return sqrt(2) * erfinv(2 * tail - 1)


# 1 − α for the smallest subnormal confidence, 2^−1074, needs more bits than mp.prec to stay below 1.
EXACT_TAIL_PREC = 1300


def parametric_var(values, confidence):
    """mean + spread · Φ⁻¹(α)."""
    with mp.workprec(EXACT_TAIL_PREC):
        mean, spread = normal_fit(values)
        return mean + spread * normal_quantile(fitted_tail(confidence))


def parametric_cvar(values, confidence):
    """mean − spread · φ(Φ⁻¹(α)) / α."""
    with mp.workprec(EXACT_TAIL_PREC):
        mean, spread = normal_fit(values)
        tail = fitted_tail(confidence)
        z = normal_quantile(tail)
        return mean - spread * exp(-(z**2) / 2) / sqrt(2 * pi) / tail


# VAR.PARAM and CVAR's parametric method where spread times the normal factor overflows (#315), as (formula, answer).
RISK_PARAMETRIC_CASES = [
    ("=VAR.PARAM({0,1.5E308},0.975)", lambda: parametric_var([0, 1.5e308], 0.975)),
    ('=CVAR({0,1.5E308},0.975,"parametric")', lambda: parametric_cvar([0, 1.5e308], 0.975)),
    ("=VAR.PARAM({0,8E307},0.9999)", lambda: parametric_var([0, 8e307], 0.9999)),
    # Mirrored: the loss quantile of a negated series, past the largest double the other way.
    ("=VAR.PARAM({0,-1.5E308},0.025)", lambda: parametric_var([0, -1.5e308], 0.025)),
    # A mean of the opposite sign that cancels part of the overflowing term.
    ("=VAR.PARAM({1.5E308,-1E307},0.95)", lambda: parametric_var([1.5e308, -1e307], 0.95)),
    ('=CVAR({1.5E308,-1E307},0.9,"parametric")', lambda: parametric_cvar([1.5e308, -1e307], 0.9)),
    # Past the largest double: -inf.
    ("=VAR.PARAM({-1E308,1E308},0.975)", lambda: parametric_var([-1e308, 1e308], 0.975)),
    ('=CVAR({-1E308,1E308},0.975,"parametric")', lambda: parametric_cvar([-1e308, 1e308], 0.975)),
]

# VAR.PARAM and CVAR's parametric method where the fit itself overflows (#319): the returns' sum, the spread, or both
# past the largest double, as (formula, answer).
RISK_FIT_OVERFLOW_CASES = [
    ("=VAR.PARAM({1E308,1.7E308},0.99)", lambda: parametric_var([1e308, 1.7e308], 0.99)),
    ('=CVAR({1E308,1.7E308},0.99,"parametric")', lambda: parametric_cvar([1e308, 1.7e308], 0.99)),
    ("=VAR.PARAM({-1.5E308,1.5E308},0.6)", lambda: parametric_var([-1.5e308, 1.5e308], 0.6)),
    ('=CVAR({-1.5E308,1.5E308},0.5,"parametric")', lambda: parametric_cvar([-1.5e308, 1.5e308], 0.5)),
    ("=VAR.PARAM({-1.4E308,1.5E308},0.5)", lambda: parametric_var([-1.4e308, 1.5e308], 0.5)),
    ('=CVAR({-1.4E308,1.5E308},0.5,"parametric")', lambda: parametric_cvar([-1.4e308, 1.5e308], 0.5)),
    # Mirrored: the loss quantile of a negated series above ½.
    ("=VAR.PARAM({1.5E308,-1.5E308},0.4)", lambda: parametric_var([1.5e308, -1.5e308], 0.4)),
    # Both the sum and the spread past it.
    ("=VAR.PARAM({1.5E308,1.7E308,-1.6E308},0.7)", lambda: parametric_var([1.5e308, 1.7e308, -1.6e308], 0.7)),
    ('=CVAR({1.5E308,1.7E308,-1.6E308},0.7,"parametric")', lambda: parametric_cvar([1.5e308, 1.7e308, -1.6e308], 0.7)),
    # At 0.5, z is 0 and VAR is the mean: returns whose plain sum overflows though they cancel to a small one, in
    # several orders, the mean taken exactly from the binary inputs.
    ("=VAR.PARAM({1E308,1E308,5,-1E308,-1E308},0.5)", lambda: parametric_var([1e308, 1e308, 5, -1e308, -1e308], 0.5)),
    ("=VAR.PARAM({5,1E308,1E308,-1E308,-1E308},0.5)", lambda: parametric_var([5, 1e308, 1e308, -1e308, -1e308], 0.5)),
    ("=VAR.PARAM({1E308,1E308,-1E308,-1E308,5},0.5)", lambda: parametric_var([1e308, 1e308, -1e308, -1e308, 5], 0.5)),
    ("=VAR.PARAM({1.7E308,1.7E308,0.1,-1.7E308,-1.7E308,0.2},0.5)", lambda: parametric_var([1.7e308, 1.7e308, 0.1, -1.7e308, -1.7e308, 0.2], 0.5)),
    ("=VAR.PARAM({0.2,1.7E308,1.7E308,-1.7E308,0.1,-1.7E308},0.5)", lambda: parametric_var([0.2, 1.7e308, 1.7e308, -1.7e308, 0.1, -1.7e308], 0.5)),
    ("=VAR.PARAM({-1.7E308,-1.7E308,-0.3,1.7E308,1.7E308},0.5)", lambda: parametric_var([-1.7e308, -1.7e308, -0.3, 1.7e308, 1.7e308], 0.5)),
    # Past the largest double: -inf or inf.
    ("=VAR.PARAM({-1.5E308,1.5E308},0.975)", lambda: parametric_var([-1.5e308, 1.5e308], 0.975)),
    ("=VAR.PARAM({1.7E308,1.7E308,1.6E308},0.01)", lambda: parametric_var([1.7e308, 1.7e308, 1.6e308], 0.01)),
]

# VAR.PARAM and CVAR's parametric method at a confidence whose double complement 1 − confidence rounds (#325), as
# (formula, answer).
RISK_SMALL_CONFIDENCE_CASES = [
    # 1 − 1E-20 rounds to 1.
    ("=VAR.PARAM({1,1.01},1E-20)", lambda: parametric_var([1, 1.01], 1e-20)),
    ('=CVAR({1,1.01},1E-20,"parametric")', lambda: parametric_cvar([1, 1.01], 1e-20)),
    # 1 − 6E-17 and 1 − 1.6E-16 round to the same double below 1.
    ("=VAR.PARAM({1.04,1.16},6E-17)", lambda: parametric_var([1.04, 1.16], 6e-17)),
    ("=VAR.PARAM({1.04,1.16},1.6E-16)", lambda: parametric_var([1.04, 1.16], 1.6e-16)),
    # About a mean of 0, CVAR's term is not lost to the mean's rounding.
    ('=CVAR({-1,1},6E-17,"parametric")', lambda: parametric_cvar([-1, 1], 6e-17)),
    ('=CVAR({-1,1},1.6E-16,"parametric")', lambda: parametric_cvar([-1, 1], 1.6e-16)),
    # Far below a unit of 1.
    ("=VAR.PARAM({0.01,-0.02},1E-100)", lambda: parametric_var([0.01, -0.02], 1e-100)),
    ('=CVAR({0.01,-0.02},1E-100,"parametric")', lambda: parametric_cvar([0.01, -0.02], 1e-100)),
    # The smallest subnormal confidence, where φ(z) is subnormal: a spread near the largest double brings the term back.
    ("=VAR.PARAM({-1,1},5E-324)", lambda: parametric_var([-1, 1], 5e-324)),
    ('=CVAR({-1E308,1E308},5E-324,"parametric")', lambda: parametric_cvar([-1e308, 1e308], 5e-324)),
    ('=CVAR({-1E308,1E308,5.67E-14},5E-324,"parametric")', lambda: parametric_cvar([-1e308, 1e308, 5.67e-14], 5e-324)),
    ('=CVAR({-1.5E308,1.5E308},5E-324,"parametric")', lambda: parametric_cvar([-1.5e308, 1.5e308], 5e-324)),
    ('=CVAR({-1,1},1E-310,"parametric")', lambda: parametric_cvar([-1, 1], 1e-310)),
    # A decimal confidence whose complement rounds.
    ("=VAR.PARAM({0.01,-0.02,0.015},0.3)", lambda: parametric_var([0.01, -0.02, 0.015], 0.3)),
    ('=CVAR({0.01,-0.02,0.015},0.3,"parametric")', lambda: parametric_cvar([0.01, -0.02, 0.015], 0.3)),
]


# The upper-tail quantiles no Excel name reaches with a subnormal target, as (name, arguments, answer).
UPPER_CASES = [
    ("gammaUpperQuantile", "Number.MIN_VALUE, 1, 1", lambda: inverse_upper(lambda x: upper_gamma(x, 1), SMALLEST, 1, 2000)),
    # P(X > x) = 1 − x^a for the beta(a, 1), so x = (1 − q)^(1/a), through log1p as 1 − q rounds to 1 at 400 bits.
    ("betaUpperQuantile", "Number.MIN_VALUE, 2 * Number.MIN_VALUE, 1", lambda: exp(log1p(-mpf(SMALLEST)) / (2 * mpf(SMALLEST)))),
]

# A t critical value past the largest double times a scale, as (name, answer). df = 1 is Cauchy: P(|T| > t) = p at
# t = cot(πp/2).
CAUCHY_TWO_TAIL = lambda p: cot(pi * mpf(p) / 2)
# OLS on x = 1, 2, 3 and y = 0, 0.1, 0 at x = 2: the fit is the mean, one residual degree of freedom, and the
# mean's and an observation's standard errors are √(s²/3) and √(4s²/3).
OLS_RESIDUAL_SQUARES = sum((mpf(y) - sum(mpf(v) for v in (0, 0.1, 0)) / 3) ** 2 for y in (0, 0.1, 0))
REACH_CASES = [
    ("=CONFIDENCE.T(2E-309,0.5,2)", lambda: CAUCHY_TWO_TAIL(2e-309) * mpf(0.5) / sqrt(2)),
    ("OLS.PREDICT mean reach", lambda: CAUCHY_TWO_TAIL(2e-309) * sqrt(OLS_RESIDUAL_SQUARES / 3)),
    ("OLS.PREDICT observation reach", lambda: CAUCHY_TWO_TAIL(2e-309) * sqrt(4 * OLS_RESIDUAL_SQUARES / 3)),
    ("QUANTREG.PREDICT reach, error √0.01", lambda: CAUCHY_TWO_TAIL(2e-309) * sqrt(mpf(0.01))),
    # 7E-17 degrees of freedom, where a difference of large logs divided by ν would lose every digit: P(|T| > t) = 1 − 2^−44.
    ("two-sided reach at 7E-17 degrees of freedom, scale 1E-100", lambda: t_upper_quantile((1 - mpf(2) ** -44) / 2, mpf(7e-17)) * mpf(1e-100)),
    # One-sided: DIST's t "ppf" is loc + scale · quantile, its quantile past the largest double.
    ('=DIST("t",5E-324,{1,0,5E-324},"ppf")', lambda: -mpf(5e-324) * cot(pi * mpf(5e-324))),
    ('=DIST("t",1E-160,{0.5,0,1E-20},"ppf")', lambda: -mpf(1e-20) * t_upper_quantile(mpf(1e-160), mpf(0.5))),
    # Above ½, with a location: loc + scale · t at the upper tail 1 − q.
    ('=DIST("t",0.975,{0.003,1E132,1E-300},"ppf")', lambda: mpf(1e132) + mpf(1e-300) * t_upper_quantile(1 - mpf(0.975), mpf(0.003))),
    # A coefficient interval's half-width at 0.003 residual degrees of freedom: its 0.975 quantile times the error.
    ("coefficient reach at 0.003 degrees of freedom, error 1E-300", lambda: t_upper_quantile(mpf(0.025), mpf(0.003)) * mpf(1e-300)),
]


# P(X ≤ 0) for X ~ Binomial(n, p) is (1 − p)^n: its scaled front's numerator is past the largest double.
SCALED_CDF_CASES = [("binomialCdf(0, 1E308, 1E-307)", lambda: exp(mpf(1e308) * log1p(-mpf(1e-307))))]


def main() -> None:
    for formula, answer in CASES:
        print(f"  [{json.dumps(formula)}, {float(answer())!r}],")
    for name, arguments, answer in UPPER_CASES:
        print(f"  {name}({arguments}): {float(answer())!r}")
    for name, answer in REACH_CASES + SCALED_CDF_CASES:
        print(f"  {name}: {float(answer())!r}")
    for formula, answer in LOCATION_SCALE_EDGE_CASES + RISK_PARAMETRIC_CASES + RISK_FIT_OVERFLOW_CASES + RISK_SMALL_CONFIDENCE_CASES:
        print(f"  {json.dumps(formula)}: {float(answer())!r}")


if __name__ == "__main__":
    main()
