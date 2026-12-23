# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference x^2 coefficients for tests/engine/test_taylorCancellation.ts: SEC and SIN of a quadratic whose chain-rule
terms nearly cancel at x^2, with the size of the larger of those terms, which bounds the coefficient's absolute error.

Each series is worked in mpmath at PRECISION_DIGITS digits from the doubles the formula's literals round to, by the
closed forms of the x^2 coefficient: sec(a0)*(tan(a0)*a2 + (1/2 + tan(a0)^2)*a1^2) for SEC, and
cos(a0)*a2 - sin(a0)*a1^2/2 for SIN. Prints each case as label, coefficient and term size, repr(float(...)).
Run with:  uv run tests/tools/generate_taylor_cancellation_reference.py
"""

import mpmath

PRECISION_DIGITS = 60
mpmath.mp.dps = PRECISION_DIGITS


def sec_terms(a0, a1, a2):
    sec, tan = mpmath.sec(a0), mpmath.tan(a0)
    return [sec * tan * a2, sec * (mpmath.mpf(1) / 2 + tan**2) * a1**2]


def sin_terms(a0, a1, a2):
    return [mpmath.cos(a0) * a2, -mpmath.sin(a0) * a1**2 / 2]


CASES = [
    ("SEC(0.5+x-1.4615463507000164*x^2)", sec_terms, (0.5, 1.0, -1.4615463507000164)),
    ("SIN(0.5+x+0.27315124492189526*x^2)", sin_terms, (0.5, 1.0, 0.27315124492189526)),
    ("SEC(0.5+7.74596669241483E152*x-8.76927810420009E305*x^2)", sec_terms, (0.5, 7.74596669241483e152, -8.76927810420009e305)),
]

if __name__ == "__main__":
    for label, terms_of, start in CASES:
        terms = terms_of(*(mpmath.mpf(c) for c in start))
        print(label, repr(float(mpmath.fsum(terms))), repr(float(max(abs(t) for t in terms))))
