# fix: POLYGAMMA past n = 170, where n! is not a double (#811)

## Finding

`polygammaBySum` formed (−1)ⁿ⁺¹·n!·ζ(n + 1, x). Past n = 170, n! is +∞, so the answer was ±∞ or NaN (#NUM!) wherever it
is a double: `POLYGAMMA(171, 1000)` where ζ underflows, and `POLYGAMMA(171, 50)` where it does not. scipy answers inf or nan.

## Fix (design settled with Codex, consult in the PR)

- `high-order-polygamma-math.ts` (new, pure): for x > 0, ψ⁽ⁿ⁾(x) = (−1)ⁿ⁺¹·F·S with
  - F = n!/xⁿ⁺¹ in logs, ln F = n·(ln(n/x) − 1) + ½ln(2πn) − ln x + Stirling's correction, its large parts in
    double-double (`ddLog`), reduced by whole ln 2s, its exp taken as a pair and multiplied by S as a pair, the product
    rounded once and the power of two restored at the end;
  - S = ζ(n + 1, x)·xⁿ⁺¹ = Σₖ (1 + k/x)^−(n+1), each term one `exp` of a `log1p`, so a term's digits do not depend on the
    order (a rounded (x + k)/x raised to the order would lose them);
  - a plain-double estimate of ln F answers 0 or ±∞ outright where F·S is surely past the doubles (S is between 1 and
    1 + x/n), so the pairs' domain and the sum's length stay bounded.
- `zeta-math.ts` `polygamma`: n > 170 goes to `pastFactorialPolygamma`. Below 0 the term at the nearest pole is past the
  doubles, except at a half-integer with an even n, where the terms about the poles cancel and ψ⁽ⁿ⁾(x) = ψ⁽ⁿ⁾(1 − x).
  n at or above 2^53 (where n + 1 is no longer a double apart from n) stays NaN, #NUM!.
- Orders up to 170 are untouched.

## Reference

`generate_special_functions_reference.py` gains `POLYGAMMA_FACTORIAL_FIXED`, appended after the existing cases, kept at
mpmath's value where scipy has none (`past_scipy`); the scipy column of an mpmath case is written as the fixture writes an
answer, so a nan does not make the JSON invalid. Each new value was also checked against Σ (1 + k/x)^−(n+1) times
exp(lnΓ(n + 1) − (n + 1)ln x) at 50 digits. A negative half-integer far below 0 (−1000.5) was left out: the generator's
Hurwitz sum cancels there past its digits.

## Checked

- The fixture cases and a generated-argument identity, ψ⁽ⁿ⁾(2x) = 2^−(n+1)·(ψ⁽ⁿ⁾(x) + ψ⁽ⁿ⁾(x + ½)), over n past 170.
