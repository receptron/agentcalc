# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "mpmath==1.3.0"]
# ///
"""Reference values for AIRY, FRESNEL, SICI, SHICHI, DAWSON, ERFINV, ERFCINV, ERFCX, SPHBESSELJ,
SPHBESSELY, HERMITE, LAGUERRE, CHEBYSHEVT, CHEBYSHEVU, GEGENBAUER, JACOBIP and GAUSSNODES, from
scipy.special 1.18.1.

Writes tests/engine/fixtures/special-functions-classical-reference.json, which
tests/engine/test_specialFunctionsClassical.ts compares the engine against. Each case is a function's
arguments drawn over a seeded grid of its real domain and scipy's answer. Each answer is also worked by
mpmath at two precisions, which must agree; where scipy is further than ACCURATE from that value (on the
case's scale), the case keeps mpmath's value and says so ("source": "mpmath"). scipy's Gauss weights are
loose past a few dozen nodes, so each rule's nodes are polished by Newton's method in mpmath and its
weights are mpmath's Christoffel numbers.

A case's "scale" is what its error is measured against: the value itself, or where the function oscillates
or its recurrence passes through larger terms, the size of those (the modulus √(Ai² + Bi²) for Airy at
x < 0, √(jₙ² + yₙ²) for spherical Bessel at x > n, the largest |Pₖ(x)| for k ≤ n for a polynomial).
Regenerate with:  uv run tests/tools/generate_special_functions_classical_reference.py  (then `yarn format`).
"""

import json
import math
import random
from pathlib import Path

import mpmath
import numpy as np
from scipy import special

SEED = 1745
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "special-functions-classical-reference.json"
ACCURATE = 1e-15
DIGITS = 50
CHECK_DIGITS = 80
AGREEMENT = 1e-35
CASES = 60
GAUSS_SIZES = [1, 2, 3, 4, 5, 8, 10, 16, 20, 32, 50, 64, 100]
LAGUERRE_ALPHAS = [0, 0.5, -0.5, 2.5]

rng = random.Random(SEED)


def uniform(low, high):
    return rng.uniform(low, high)


def log_uniform(low, high):
    return 10 ** rng.uniform(math.log10(low), math.log10(high))


def signed(value):
    return value if rng.random() < 0.7 else -value


# ---- the true values, in mpmath

def airy_mp(x, kind):
    x = mpmath.mpf(x)
    return {"Ai": lambda: mpmath.airyai(x), "Aip": lambda: mpmath.airyai(x, 1), "Bi": lambda: mpmath.airybi(x), "Bip": lambda: mpmath.airybi(x, 1)}[kind]()


def airy_scale(x, kind):
    if x >= 0:
        return None
    first, second = ("Ai", "Bi") if kind in ("Ai", "Bi") else ("Aip", "Bip")
    return mpmath.sqrt(airy_mp(x, first) ** 2 + airy_mp(x, second) ** 2)


def sici_mp(x, kind):
    x = mpmath.mpf(x)
    if kind == "Si":
        return mpmath.si(x)
    return mpmath.re(mpmath.ci(abs(x)))


def shichi_mp(x, kind):
    x = mpmath.mpf(x)
    return mpmath.shi(x) if kind == "Shi" else mpmath.chi(abs(x))


def dawson_mp(x):
    x = mpmath.mpf(x)
    return mpmath.sqrt(mpmath.pi) / 2 * mpmath.exp(-x * x) * mpmath.erfi(x)


def erfcinv_mp(z):
    z = mpmath.mpf(z)
    if z == 1:
        return mpmath.mpf(0)
    guess = special.erfcinv(float(z))
    return mpmath.findroot(lambda t: mpmath.erfc(t) - z, mpmath.mpf(guess))


def erfcx_mp(x):
    x = mpmath.mpf(x)
    return mpmath.exp(x * x) * mpmath.erfc(x)


def spherical_mp(n, x, kind):
    x = mpmath.mpf(x)
    z = abs(x)
    root = mpmath.sqrt(mpmath.pi / (2 * z))
    if kind == "j":
        value = root * mpmath.besselj(n + mpmath.mpf(1) / 2, z)
        return value if x > 0 or n % 2 == 0 else -value
    value = root * mpmath.bessely(n + mpmath.mpf(1) / 2, z)
    return value if x > 0 or n % 2 == 1 else -value


def spherical_scale(n, x, kind):
    if abs(x) <= n:
        return None
    return mpmath.sqrt(spherical_mp(n, x, "j") ** 2 + spherical_mp(n, x, "y") ** 2)


POLYNOMIALS = {
    "HERMITE": lambda n, x: mpmath.hermite(n, x),
    "LAGUERRE": lambda n, x, alpha: mpmath.laguerre(n, alpha, x),
    "CHEBYSHEVT": lambda n, x: mpmath.chebyt(n, x),
    "CHEBYSHEVU": lambda n, x: mpmath.chebyu(n, x),
    "GEGENBAUER": lambda n, alpha, x: mpmath.gegenbauer(n, alpha, x),
    "JACOBIP": lambda n, alpha, beta, x: mpmath.jacobi(n, alpha, beta, x),
}


def polynomial_scale(name, args):
    n, rest = int(args[0]), [mpmath.mpf(value) for value in args[1:]]
    return max(abs(POLYNOMIALS[name](k, *rest)) for k in range(n + 1))


# ---- the arguments drawn

def airy_args():
    kind = rng.choice(["Ai", "Aip", "Bi", "Bip"])
    pick = rng.random()
    if pick < 0.6:
        return [uniform(-12, 12), kind]
    if pick < 0.8:
        return [-log_uniform(12, 5000), kind]
    return [log_uniform(9, 100), kind]


def fresnel_args():
    x = uniform(0, 8) if rng.random() < 0.7 else log_uniform(8, 1e5)
    return [signed(x), rng.choice(["S", "C"])]


def sici_args():
    x = uniform(0.01, 10) if rng.random() < 0.6 else log_uniform(10, 1e5)
    return [signed(x), rng.choice(["Si", "Ci"])]


def shichi_args():
    x = uniform(0.01, 10) if rng.random() < 0.6 else uniform(10, 700)
    return [signed(x), rng.choice(["Shi", "Chi"])]


def dawson_args():
    return [signed(uniform(0, 10) if rng.random() < 0.7 else log_uniform(10, 1e6))]


def erfinv_args():
    pick = rng.random()
    if pick < 0.6:
        return [uniform(-1, 1)]
    return [signed(1 - log_uniform(1e-15, 0.5))]


def erfcinv_args():
    pick = rng.random()
    if pick < 0.4:
        return [uniform(0, 2)]
    if pick < 0.8:
        return [log_uniform(1e-300, 1)]
    return [2 - log_uniform(1e-15, 0.5)]


def erfcx_args():
    pick = rng.random()
    if pick < 0.5:
        return [uniform(-5, 5)]
    if pick < 0.7:
        return [-uniform(5, 26)]
    return [log_uniform(5, 1e8)]


def spherical_args():
    n = rng.randint(0, 12) if rng.random() < 0.6 else rng.randint(13, 300)
    return [n, signed(log_uniform(1e-3, 1e3))]


def degree(low, high):
    return rng.randint(low, high)


def hermite_args():
    return [degree(0, 60), uniform(-10, 10)]


def laguerre_args():
    n = degree(0, 60)
    alpha = 0 if rng.random() < 0.3 else uniform(-0.95, 6)
    return [n, uniform(0, 4 * n + 10), alpha]


def chebyshev_args():
    return [degree(0, 200), uniform(-1.2, 1.2)]


def gegenbauer_args():
    return [degree(0, 60), uniform(-0.45, 6), uniform(-1.1, 1.1)]


def jacobi_args():
    return [degree(0, 60), uniform(-0.95, 5), uniform(-0.95, 5), uniform(-1.1, 1.1)]


def kinded(values, kinds):
    return lambda x, kind: values(x)[kinds.index(kind)]


FUNCTIONS = {
    "AIRY": (airy_args, kinded(special.airy, ["Ai", "Aip", "Bi", "Bip"]), airy_mp, airy_scale),
    "FRESNEL": (fresnel_args, kinded(special.fresnel, ["S", "C"]), lambda x, k: mpmath.fresnels(x) if k == "S" else mpmath.fresnelc(x), None),
    "SICI": (sici_args, kinded(special.sici, ["Si", "Ci"]), sici_mp, lambda x, kind: None if kind == "Si" else min(mpmath.mpf(1), 1 / mpmath.mpf(abs(x)))),
    "SHICHI": (shichi_args, kinded(special.shichi, ["Shi", "Chi"]), shichi_mp, lambda x, kind: mpmath.mpf(0.5) if kind == "Chi" and abs(x) < 1 else None),
    "DAWSON": (dawson_args, special.dawsn, dawson_mp, None),
    "ERFINV": (erfinv_args, special.erfinv, lambda y: mpmath.erfinv(y), None),
    "ERFCINV": (erfcinv_args, special.erfcinv, erfcinv_mp, None),
    "ERFCX": (erfcx_args, special.erfcx, erfcx_mp, None),
    "SPHBESSELJ": (spherical_args, lambda n, x: special.spherical_jn(n, x), lambda n, x: spherical_mp(n, x, "j"), lambda n, x: spherical_scale(n, x, "j")),
    "SPHBESSELY": (spherical_args, lambda n, x: special.spherical_yn(n, x), lambda n, x: spherical_mp(n, x, "y"), lambda n, x: spherical_scale(n, x, "y")),
    "HERMITE": (hermite_args, special.eval_hermite, POLYNOMIALS["HERMITE"], lambda *args: polynomial_scale("HERMITE", args)),
    "LAGUERRE": (laguerre_args, lambda n, x, a: special.eval_genlaguerre(n, a, x), POLYNOMIALS["LAGUERRE"], lambda *args: polynomial_scale("LAGUERRE", args)),
    "CHEBYSHEVT": (chebyshev_args, special.eval_chebyt, POLYNOMIALS["CHEBYSHEVT"], lambda *args: polynomial_scale("CHEBYSHEVT", args)),
    "CHEBYSHEVU": (chebyshev_args, special.eval_chebyu, POLYNOMIALS["CHEBYSHEVU"], lambda *args: polynomial_scale("CHEBYSHEVU", args)),
    "GEGENBAUER": (gegenbauer_args, special.eval_gegenbauer, POLYNOMIALS["GEGENBAUER"], lambda *args: polynomial_scale("GEGENBAUER", args)),
    "JACOBIP": (jacobi_args, special.eval_jacobi, POLYNOMIALS["JACOBIP"], lambda *args: polynomial_scale("JACOBIP", args)),
}


def at_digits(function, args, digits):
    with mpmath.workdps(digits):
        try:
            value = mpmath.mpmathify(function(*args))
        except (ValueError, ZeroDivisionError, OverflowError):
            return None
        return value if mpmath.isfinite(value) else None


def true_value(function, args):
    value, check = at_digits(function, args, DIGITS), at_digits(function, args, CHECK_DIGITS)
    if value is None or check is None:
        return None
    with mpmath.workdps(CHECK_DIGITS):
        if abs(value - check) > AGREEMENT * max(abs(check), mpmath.mpf(10) ** -300):
            raise ValueError(f"mpmath disagrees with itself at {args}")
    return check


def written(value):
    return value if math.isfinite(value) else "#NUM!"


def case(name):
    draw, scipy_function, mp_function, scale_function = FUNCTIONS[name]
    args = draw()
    scipy_value = float(scipy_function(*args))
    exact = true_value(mp_function, args)
    if exact is None or not math.isfinite(float(exact)):
        return {"function": name, "args": args, "expected": written(scipy_value)}
    with mpmath.workdps(DIGITS):
        scale = scale_function(*args) if scale_function else None
        size = float(max(abs(exact), scale if scale is not None else 0))
    entry = {"function": name, "args": args, "expected": written(scipy_value)}
    if size != abs(float(exact)):
        entry["scale"] = size
    if not math.isfinite(scipy_value) or abs(scipy_value - float(exact)) > ACCURATE * size:
        entry.update({"expected": float(exact), "source": "mpmath", "scipy": written(scipy_value)})
    return entry


# ---- Gauss rules

def gauss_recurrence(family, alpha):
    if family == "legendre":
        return (lambda k: 0), (lambda k: mpmath.mpf(k * k) / (4 * k * k - 1)), mpmath.mpf(2)
    if family == "hermite":
        return (lambda k: 0), (lambda k: mpmath.mpf(k) / 2), mpmath.sqrt(mpmath.pi)
    alpha = mpmath.mpf(alpha)
    return (lambda k: 2 * k + alpha + 1), (lambda k: k * (k + alpha)), mpmath.gamma(alpha + 1)


def orthonormal(recurrence, n, x):
    a, b, mu0 = recurrence
    previous, current, previous_slope, slope, total = mpmath.mpf(0), 1 / mpmath.sqrt(mu0), mpmath.mpf(0), mpmath.mpf(0), mpmath.mpf(0)
    for k in range(n):
        total += current * current
        root, root_next = (mpmath.sqrt(b(k)) if k > 0 else 0), mpmath.sqrt(b(k + 1))
        following = ((x - a(k)) * current - root * previous) / root_next
        following_slope = ((x - a(k)) * slope + current - root * previous_slope) / root_next
        previous, current, previous_slope, slope = current, following, slope, following_slope
    return current, slope, total


def polished_node(recurrence, n, start):
    x = mpmath.mpf(start)
    for _ in range(8):
        value, slope, _ = orthonormal(recurrence, n, x)
        x -= value / slope
    return x, 1 / orthonormal(recurrence, n, x)[2]


def gauss_case(family, n, alpha):
    scipy_rule = {"legendre": lambda: special.roots_legendre(n), "hermite": lambda: special.roots_hermite(n), "laguerre": lambda: special.roots_genlaguerre(n, alpha)}[family]()
    with mpmath.workdps(DIGITS):
        recurrence = gauss_recurrence(family, alpha)
        pairs = [polished_node(recurrence, n, start) for start in scipy_rule[0]]
    nodes, weights = [float(x) for x, _ in pairs], [float(w) for _, w in pairs]
    loose = any(abs(s - t) > ACCURATE * max(abs(t), 1) for s, t in zip(scipy_rule[0], nodes)) or any(abs(s - t) > ACCURATE * t for s, t in zip(scipy_rule[1], weights))
    entry = {"family": family, "n": n, "alpha": alpha, "nodes": nodes, "weights": weights}
    if loose:
        entry["source"] = "mpmath"
    return entry


def main():
    cases = [case(name) for name in FUNCTIONS for _ in range(CASES)]
    rules = [gauss_case(family, n, 0) for family in ("legendre", "hermite") for n in GAUSS_SIZES] + [gauss_case("laguerre", n, alpha) for n in GAUSS_SIZES for alpha in LAGUERRE_ALPHAS]
    lines = ",\n".join(f"  {json.dumps(each)}" for each in cases)
    rule_lines = ",\n".join(f"  {json.dumps(each)}" for each in rules)
    OUT.write_text(f'{{"scipy": "1.18.1", "mpmath": "1.3.0", "seed": {SEED}, "cases": [\n{lines}\n], "rules": [\n{rule_lines}\n]}}\n')


with np.errstate(all="ignore"):
    main()
