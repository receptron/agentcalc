# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "mpmath==1.3.0"]
# ///
"""Reference values for ZETA, DIGAMMA, POLYGAMMA, BETA, GAMMAINC, BETAINC, EXPINT, EI, LAMBERTW,
LEGENDRE, ELLIPK, ELLIPE and HYP2F1, from scipy.special 1.18.1.

Writes tests/engine/fixtures/special-functions-reference.json, which
tests/engine/test_specialFunctions.ts compares the engine against. Each case is the function's
arguments drawn over a seeded grid of its real domain and scipy's answer, or "#NUM!" where scipy
answers inf or nan (but for a fixed case marked past_scipy, which keeps mpmath's finite value). Each answer is also worked by mpmath at two precisions, which must agree (mpmath's
zeta(s, q) was found wrong in the tenth digit at a large q even at 60 digits, so the Hurwitz zeta is
summed here instead: its first terms directly and the rest by Euler-Maclaurin): where
scipy is further from that value than ACCURATE, the case keeps mpmath's value and says so
("source": "mpmath"), so the engine is held to the true value where scipy itself is loose (hyp2f1
near its singular lines and LambertW near its branch point, mostly).
Regenerate with:  uv run tests/tools/generate_special_functions_reference.py  (then `yarn format`).
"""

import json
import math
import random
from pathlib import Path

import mpmath
import numpy as np
from scipy import special

SEED = 1600
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "special-functions-reference.json"
# A few units in the last place: scipy further than this from the true value is held loose there.
ACCURATE = 1e-15
# The digits mpmath works the true value to, and the higher precision it must agree with.
DIGITS = 60
CHECK_DIGITS = 120
AGREEMENT = 1e-30

rng = random.Random(SEED)


def uniform(low, high):
    return rng.uniform(low, high)


def log_uniform(low, high):
    return 10 ** rng.uniform(math.log10(low), math.log10(high))


def zeta_args():
    kind = rng.random()
    if kind < 0.3:
        return [uniform(-40, 40)]
    if kind < 0.4:
        return [float(rng.randint(-30, 30))]
    if kind < 0.8:
        return [uniform(1.01, 30), log_uniform(0.01, 100)]
    return [float(rng.randint(2, 12)), uniform(-8, 0)]


def digamma_args():
    kind = rng.random()
    if kind < 0.2:
        return [1.4616321449683623 + uniform(-0.5, 0.5)]
    if kind < 0.3:
        return [-0.504083008264455409 + uniform(-0.3, 0.3)]
    return [uniform(-30, 60) if kind < 0.8 else log_uniform(1e-8, 1e6)]


def polygamma_args():
    return [float(rng.randint(0, 8)), uniform(-10, 30) if rng.random() < 0.7 else log_uniform(1e-3, 1e4)]


# Negative x close to a half-integer, where the Hurwitz sum's terms about x's poles cancel. Drawn from a stream of
# their own, after the grid, so every case above keeps its draw.
near_half_rng = random.Random(SEED + 1)
NEAR_HALF_CASES = 40


# Orders whose cot⁽ⁿ⁾ polynomial has coefficients past the doubles, beside a half-integer and elsewhere below 0, and a
# value just past the largest double beside a pole.
POLYGAMMA_FIXED = [[164.0, -1.5], [158.0, -0.5], [166.0, -20.5], [150.0, -3.4999], [101.0, -0.0351779624560461]]
# Orders and x where ζ(n + 1, x) falls below the doubles but n!·ζ does not, at either sign of x, past LARGE_Q among them.
POLYGAMMA_UNDERFLOW_FIXED = [[140.0, 201.5], [100.0, 2000.0], [140.0, -200.5], [60.0, 1000000.0], [170.0, 300.25], [150.0, -250.5], [40.0, 100000001.0], [39.0, 70426013.34300704]]
# Orders past 170, where n! is past the doubles though ψ⁽ⁿ⁾(x) is not, ζ(n + 1, x) underflowing or not; an even order at a
# negative half-integer, where the terms about the poles cancel; orders far past it near x = n/e; and answers either side
# of the largest double. scipy answers inf or nan.
POLYGAMMA_FACTORIAL_FIXED = [[171.0, 1000.0], [200.0, 1000.0], [200.0, -150.5], [171.0, 50.0], [172.0, -10.5], [171.0, -10.5], [10000.0, 3700.0], [1000000.0, 367879.5], [171.0, 3000.0], [754.0, 108.14124484136171], [567.0, 59.65269695118805]]


def polygamma_near_half_args():
    offset = near_half_rng.choice([-1, 1]) * 10 ** near_half_rng.uniform(-9, -2)
    return [float(near_half_rng.randint(1, 8)), -near_half_rng.randint(0, 30) - 0.5 + offset]


def beta_args():
    if rng.random() < 0.7:
        return [log_uniform(1e-3, 300), log_uniform(1e-3, 300)]
    return [uniform(-12, 12), uniform(-12, 12)]


def gammainc_args():
    a = log_uniform(1e-3, 300)
    x = a * log_uniform(1e-3, 10) if rng.random() < 0.8 else log_uniform(1e-6, 1e3)
    return [a, x, rng.random() < 0.5]


def betainc_args():
    return [log_uniform(1e-2, 200), log_uniform(1e-2, 200), rng.random()]


def expint_args():
    return [log_uniform(1e-6, 700)]


def ei_args():
    x = log_uniform(1e-6, 700)
    return [x if rng.random() < 0.6 else -x]


def lambertw_args():
    if rng.random() < 0.6:
        kind = rng.random()
        x = -1 / math.e + log_uniform(1e-14, 0.3) if kind < 0.3 else uniform(-0.36, 3) if kind < 0.6 else log_uniform(1e-10, 1e300)
        return [x, 0.0]
    x = -1 / math.e + log_uniform(1e-14, 0.3) if rng.random() < 0.4 else -log_uniform(1e-300, 0.36)
    return [min(x, -1e-300), -1.0]


def legendre_args():
    return [float(rng.randint(-20, 200)), uniform(-1, 1) if rng.random() < 0.8 else uniform(-3, 3)]


def ellip_args():
    kind = rng.random()
    return [1 - log_uniform(1e-15, 1) if kind < 0.4 else uniform(-10, 1) if kind < 0.8 else -log_uniform(10, 1e8)]


def hyp2f1_args():
    kind = rng.random()
    a, b, c = (uniform(-8, 8) for _ in range(3))
    if kind < 0.1:
        a = float(rng.randint(-8, 0))
    elif kind < 0.25:
        c = a + b + rng.randint(-3, 3)
    x = uniform(-1, 0.5) if rng.random() < 0.4 else 1 - log_uniform(1e-6, 0.5) if rng.random() < 0.5 else -log_uniform(1, 1e4)
    return [a, b, c, x]


HURWITZ_DIRECT_TERMS = 200
HURWITZ_BERNOULLI_TERMS = 30


def hurwitz_mp(s, q):
    """ζ(s, q) at mpmath's working precision: the first terms summed, past 0 for a negative q, then the Euler-Maclaurin tail."""
    s, q = mpmath.mpf(s), mpmath.mpf(q)
    direct_terms = HURWITZ_DIRECT_TERMS + max(0, int(mpmath.ceil(-q)))
    head = mpmath.fsum((q + k) ** (-s) for k in range(direct_terms))
    w = q + direct_terms
    terms = (mpmath.bernoulli(2 * j) / mpmath.factorial(2 * j) * mpmath.rf(s, 2 * j - 1) * w ** (-s - 2 * j + 1) for j in range(1, HURWITZ_BERNOULLI_TERMS))
    return head + w ** (1 - s) / (s - 1) + w ** (-s) / 2 + mpmath.fsum(terms)


def polygamma_mp(n, x):
    """ψ⁽ⁿ⁾(x) as (−1)ⁿ⁺¹ n! ζ(n + 1, x) summed here: mpmath's polygamma disagrees with itself between 60 and 120
    digits at orders past 150 below 0."""
    n = int(n)
    return mpmath.digamma(x) if n == 0 else (-1) ** (n + 1) * mpmath.factorial(n) * hurwitz_mp(n + 1, x)


def gammainc_scipy(a, x, upper):
    return special.gammaincc(a, x) if upper else special.gammainc(a, x)


def gammainc_mp(a, x, upper):
    return mpmath.gammainc(a, x, mpmath.inf, regularized=True) if upper else mpmath.gammainc(a, 0, x, regularized=True)


def lambertw_scipy(x, branch):
    w = special.lambertw(x, int(branch))
    return w.real if abs(w.imag) == 0 else math.nan


FUNCTIONS = {
    "ZETA": (zeta_args, lambda s, q=None: special.zeta(s) if q is None else special.zeta(s, q), lambda s, q=None: mpmath.zeta(s) if q is None else hurwitz_mp(s, q)),
    "DIGAMMA": (digamma_args, special.digamma, mpmath.digamma),
    "POLYGAMMA": (polygamma_args, lambda n, x: special.polygamma(int(n), x), polygamma_mp),
    "BETA": (beta_args, special.beta, mpmath.beta),
    "GAMMAINC": (gammainc_args, gammainc_scipy, gammainc_mp),
    "BETAINC": (betainc_args, special.betainc, lambda a, b, x: mpmath.betainc(a, b, 0, x, regularized=True)),
    "EXPINT": (expint_args, special.exp1, mpmath.e1),
    "EI": (ei_args, special.expi, mpmath.ei),
    "LAMBERTW": (lambertw_args, lambertw_scipy, lambda x, k: mpmath.lambertw(x, int(k)).real),
    "LEGENDRE": (legendre_args, lambda n, x: special.eval_legendre(int(n), x), lambda n, x: mpmath.legendre(int(n) if n >= 0 else -int(n) - 1, x)),
    "ELLIPK": (ellip_args, special.ellipk, mpmath.ellipk),
    "ELLIPE": (ellip_args, special.ellipe, mpmath.ellipe),
    "HYP2F1": (hyp2f1_args, special.hyp2f1, mpmath.hyp2f1),
}
CASES = {"ZETA": 160, "DIGAMMA": 120, "POLYGAMMA": 120, "BETA": 120, "GAMMAINC": 120, "BETAINC": 100, "EXPINT": 80, "EI": 100,
         "LAMBERTW": 140, "LEGENDRE": 120, "ELLIPK": 80, "ELLIPE": 80, "HYP2F1": 300}


def written(value):
    return float(value) if math.isfinite(value) else "#NUM!"


def at_digits(mp_function, args, digits):
    with mpmath.workdps(digits):
        try:
            value = mpmath.mpc(mp_function(*args))
        except (ValueError, ZeroDivisionError, OverflowError):
            return None
        return value.real if value.imag == 0 and mpmath.isfinite(value.real) else None


def true_value(mp_function, args):
    value, check = at_digits(mp_function, args, DIGITS), at_digits(mp_function, args, CHECK_DIGITS)
    if value is None or check is None:
        return math.nan
    with mpmath.workdps(CHECK_DIGITS):
        if abs(value - check) > AGREEMENT * abs(check):
            raise ValueError(f"mpmath disagrees with itself at {args}")
    return float(check)


def case(name, draw=None, past_scipy=False):
    grid_draw, scipy_function, mp_function = FUNCTIONS[name]
    args = (draw or grid_draw)()
    scipy_value = float(scipy_function(*args))
    exact = true_value(mp_function, args)
    entry = {"function": name, "args": args, "expected": written(scipy_value)}
    loose = math.isfinite(exact) and (abs(scipy_value - exact) > ACCURATE * abs(exact) if math.isfinite(scipy_value) else past_scipy)
    if loose:
        entry.update({"expected": exact, "source": "mpmath", "scipy": written(scipy_value)})
    return entry


def main():
    cases = [case(name) for name in FUNCTIONS for _ in range(CASES[name])]
    cases += [case("POLYGAMMA", polygamma_near_half_args) for _ in range(NEAR_HALF_CASES)]
    cases += [case("POLYGAMMA", lambda args=args: args) for args in POLYGAMMA_FIXED + POLYGAMMA_UNDERFLOW_FIXED]
    cases += [case("POLYGAMMA", lambda args=args: args, past_scipy=True) for args in POLYGAMMA_FACTORIAL_FIXED]
    lines = ",\n".join(f"  {json.dumps(each)}" for each in cases)
    OUT.write_text(f'{{"scipy": "1.18.1", "mpmath": "1.3.0", "seed": {SEED}, "cases": [\n{lines}\n]}}\n')


with np.errstate(all="ignore"):
    main()
