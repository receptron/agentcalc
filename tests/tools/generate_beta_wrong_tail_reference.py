# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for tests/engine/test_betaWrongTail.ts and the BINOM.DIST cases in test_betaHugeSecondShape.ts
where x rounds to 1 below the turning point.

The incomplete beta cases use mpmath's betainc at 60 digits, with x and 1 − x taken exactly from the doubles the test
passes. The BINOM.DIST cases sum the binomial terms directly at 80 digits: betainc does not reach shapes near 1E308.
Prints one line per value; paste them into the tests.
Regenerate with:  uv run tests/tools/generate_beta_wrong_tail_reference.py
"""

import mpmath

BETA_DIGITS = 60
BINOMIAL_DIGITS = 80


def upper_tail_beside_huge_shape() -> mpmath.mpf:
    """I_(1−x)(1E22, 0.5) at x = 1E-20, which is the integral of Beta(0.5, 1E22) from x to 1."""
    x = mpmath.mpf(1e-20)
    return mpmath.betainc(0.5, mpmath.mpf(1e22), x, 1, regularized=True)


def power_tail(a: float, complement_double: float) -> mpmath.mpf:
    """I_x(a, 1) = x^a with 1 − x the double given."""
    return (1 - mpmath.mpf(complement_double)) ** mpmath.mpf(a)


def tie_near_half() -> mpmath.mpf:
    """BETA.DIST at x = ½ + 11·2^−53 with shapes 5.1E-15 and 5.151E-20, whose turn lies just past x."""
    x = mpmath.mpf(0.5) + 11 * mpmath.mpf(2) ** -53
    return mpmath.betainc(
        mpmath.mpf(5.1e-15), mpmath.mpf(5.151e-20), 0, x, regularized=True
    )


def binomial_cdf(k: int, trials: float, p: float) -> mpmath.mpf:
    n, q = mpmath.mpf(trials), mpmath.mpf(p)
    coefficient, total = mpmath.mpf(1), mpmath.mpf(0)
    for j in range(k + 1):
        total += coefficient * q**j * mpmath.exp((n - j) * mpmath.log1p(-q))
        coefficient = coefficient * (n - j) / (j + 1)
    return total


def main() -> None:
    mpmath.mp.dps = BETA_DIGITS
    print(
        "I_(1-x)(1E22, 0.5) at x = 1E-20:",
        repr(float(upper_tail_beside_huge_shape())),
    )
    print("x^1E20 with 1 - x = 40 / 1E20:", repr(float(power_tail(1e20, 40 / 1e20))))
    mpmath.mp.dps = BINOMIAL_DIGITS
    print(
        "BETA.DIST(0.5+11*2^(-53),5.1E-15,5.151E-20,TRUE):",
        repr(float(tie_near_half())),
    )
    for k, trials, p in [(0, 1e308, 4e-307), (0, 5e307, 8e-307), (3, 1e307, 1.7e-306)]:
        print(
            f"BINOM.DIST({k},{trials:g},{p:g},TRUE):",
            repr(float(binomial_cdf(k, trials, p))),
        )


if __name__ == "__main__":
    main()
