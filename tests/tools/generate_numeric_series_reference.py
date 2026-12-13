# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference values for NSUM, NPRODUCT and INVLAPLACE, from mpmath 1.3.0's nsum, nprod and
invertlaplace(method="stehfest").

Writes tests/engine/fixtures/numeric-series-reference.json, which tests/engine/test_numericSeries.ts
compares the engine against. Each case is a formula and mpmath's value. The series are drawn from seeded
families: power-law terms (ζ-like), alternating terms, geometric terms with a polynomial factor, and
products converging like Π(1 + c/k²); the transforms from smooth ones (exponentials, powers, square
roots, exp(−a√s)/s). Each value is worked at mpmath's default precision and again at 30 digits; a drawn
series where the two disagree past AGREEMENT is left out, as nsum itself has not settled it. The named
series carry their closed forms (ζ(1.5), π/tanh π, …), which nsum is checked against only where it settles.
Regenerate with:  uv run tests/tools/generate_numeric_series_reference.py  (then `yarn format`).
"""

import json
import random
from pathlib import Path

import mpmath

SEED = 1747
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "numeric-series-reference.json"
CASES = 12
AGREEMENT = 1e-12
LAPLACE_AGREEMENT = 1e-9


def rounded(rng, low, high, digits=2):
    return round(rng.uniform(low, high), digits)


def series_families(rng):
    """(formula, mpmath term, start) for each family, CASES of each."""
    cases = []
    for _ in range(CASES):
        p, c = rng.choice([2, 2.5, 3, 4]), rounded(rng, 0, 3)
        cases.append((f'=NSUM(LAMBDA(k, 1/(k^{p}+{c})), 1, "inf")', lambda k, p=p, c=c: 1 / (k**p + c), 1))
    for _ in range(CASES):
        p, c = rng.choice([0.5, 1, 2]), rounded(rng, 0.5, 3)
        cases.append((f"=NSUM(LAMBDA(k, (-1)^k/(k+{c})^{p}), 0)", lambda k, p=p, c=c: (-1) ** k / (k + c) ** p, 0))
    for _ in range(CASES):
        a, p = rounded(rng, -0.9, 0.9), rng.choice([0, 1, 2])
        cases.append((f"=NSUM(LAMBDA(k, ({a})^k*k^{p}), 1)", lambda k, a=a, p=p: mpmath.mpf(a) ** k * k**p, 1))
    for _ in range(CASES):
        c = rounded(rng, -0.9, 2)
        cases.append((f'=NPRODUCT(LAMBDA(k, 1+({c})/k^2), 1, "inf")', lambda k, c=c: 1 + mpmath.mpf(c) / k**2, 1))
    return cases


def named_series():
    """Series and products with closed forms, which stand as the reference where nsum itself is loose."""
    with mpmath.workdps(30):
        return [
            ('=NSUM(LAMBDA(k, 1/k^2), 1, "inf")', mpmath.pi**2 / 6),
            ("=NSUM(LAMBDA(k, 1/k^3), 1)", mpmath.zeta(3)),
            ("=NSUM(LAMBDA(k, k^-1.5), 1)", mpmath.zeta(1.5)),
            ("=NSUM(LAMBDA(k, (-1)^k/(2*k+1)), 0)", mpmath.pi / 4),
            ("=NSUM(LAMBDA(k, 1/FACT(k)), 0)", mpmath.e),
            ("=NSUM(LAMBDA(k, 1/(k^2+1)), -1E+308, 1E+308)", mpmath.pi / mpmath.tanh(mpmath.pi)),
            ('=NPRODUCT(LAMBDA(k, 1-1/(4*k^2)), 1, "inf")', 2 / mpmath.pi),
            ("=NPRODUCT(LAMBDA(k, 1+1/k^2), 1)", mpmath.sinh(mpmath.pi) / mpmath.pi),
        ]


def evaluate(formula, term, start):
    is_product = formula.startswith("=NPRODUCT")
    method = mpmath.nprod if is_product else mpmath.nsum
    interval = [-mpmath.inf, mpmath.inf] if start is None else [start, mpmath.inf]
    values = []
    for dps in (15, 30):
        with mpmath.workdps(dps):
            values.append(method(term, interval))
    settled = abs(values[0] - values[1]) <= AGREEMENT * abs(values[1])
    return float(values[1]) if settled else None


def laplace_cases(rng):
    families = [
        ("1/(s+{a})", lambda a: lambda s: 1 / (s + a)),
        ("1/(s+{a})^2", lambda a: lambda s: 1 / (s + a) ** 2),
        ("1/SQRT(s+{a})", lambda a: lambda s: 1 / mpmath.sqrt(s + a)),
        ("1/(s*(s+{a}))", lambda a: lambda s: 1 / (s * (s + a))),
        ("EXP(-{a}*SQRT(s))/s", lambda a: lambda s: mpmath.exp(-a * mpmath.sqrt(s)) / s),
        ("1/s^{a}", lambda a: lambda s: s ** (-a)),
    ]
    cases = []
    for text, make in families:
        for _ in range(CASES // 2):
            a, t = rounded(rng, 0.5, 3), rounded(rng, 0.2, 5)
            transform = make(mpmath.mpf(a))
            values = []
            for dps in (15, 30):
                with mpmath.workdps(dps):
                    values.append(mpmath.invertlaplace(transform, t, method="stehfest"))
            assert abs(values[0] - values[1]) <= LAPLACE_AGREEMENT * max(1, abs(values[1])), (text, a, t, values)
            cases.append({"formula": f"=INVLAPLACE(LAMBDA(s, {text.format(a=a)}), {t})", "expected": float(values[1])})
    return cases


def main():
    rng = random.Random(SEED)
    named = [{"formula": f, "expected": float(exact)} for f, exact in named_series()]
    drawn = [{"formula": f, "expected": evaluate(f, term, start)} for f, term, start in series_families(rng)]
    series = named + [case for case in drawn if case["expected"] is not None]
    cases = series + laplace_cases(rng)
    OUT.write_text(json.dumps({"source": "mpmath 1.3.0", "seed": SEED, "cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
