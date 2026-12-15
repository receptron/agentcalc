# fix: the incomplete beta's continued fraction near x = 1 (#179)

## Problem

Below the turning point `regularizedBetaFromLogs` evaluates I_x(a, b) as front · F / a, with F the continued fraction
1 / (1 + d₁ / (1 + d₂ / …)) by Lentz's method. Its odd coefficients are −(a + m)(a + b + m) x / ((a + 2m)(a + 2m + 1)).
With a large and x near 1 they are close to −1, so each 1 + d_odd, in the first denominator and in every C and D of
the recurrence, cancels down to about 1 − x, and x carries 1 − x only to the precision of 1. The digits lost grow
with a: the issue's example was visibly off, and the t, F and beta distributions reach the
same fraction (`=T.DIST.RT(5,1E7)`, `=F.DIST.RT(30,1,1E10)`, `=BETA.DIST(1-1E-12,1E13,0.5,TRUE)`).
The front, a ln x + b ln(1 − x) − ln B(a, b), was checked against mpmath and is not the source.

## Approach

`src/engine/functions/beta-fraction-near-one-math.ts`, pure:

- `oddLevelFromComplement(m, 1 − x, a, b)`: 1 + d_odd rewritten over the complement,
  (a(2m + 1 − b) + m(3m + 2 − b) + (a + m)(a + b + m)(1 − x)) / ((a + 2m)(a + 2m + 1)), and at m = 0 the first
  denominator ((a + b)(1 − x) + 1 − b) / (a + 1). Every term is positive while b stays below 2m + 1, so nothing cancels.
- `betaFractionNearOne(x, 1 − x, a, b)`: Lentz's recurrence with C − 1 = k / C′ and D − 1 = −k D′ D carried as
  products, so 1 + k / C′ and 1 + k D′ are formed as (1 + k) + k(C′⁻¹ − 1) and (1 + k) + k(D′ − 1), from the exact
  1 + k and a small correction, instead of by a subtraction near 1.

`betaContinuedFraction` takes 1 − x too and uses the new form past x = ½, where 1 − x is the more exact of the two.
Up to ½ it is main's code, bit for bit. Past ½ the regrouped numerator can still cancel when b is large, but only
where the old form did too: below the turning point with x > ½, a exceeds b, and the cancellation is no worse than
main's. Both callers pass the complement they already have: the lower side (x, 1 − x) and the upper side (1 − x, x).

## Verification

- mpmath 1.3.0 fixture, `tests/tools/generate_beta_near_one_reference.py`: large first shapes across the range, second
  shapes tiny, ½ and 3, 1 − x a multiple of 1/a well below the turning point, and each case mirrored to the upper side.
- Closed forms at generated huge first shapes, I_x(a, 1) = x^a and I_x(a, 2) = x^a (1 + a(1 − x)); the symmetry
  I_x(a, b) + I_(1−x)(b, a) = 1 at moderate shapes, where one side takes the new form and the other main's.
- The sheet formulas above against mpmath and scipy 1.18.1; the issue's subnormal example rounds to 0.
- Pure-function tests in both directions: values that do not cancel, the cancelling first denominator, x = 1, NaN.
- Differential against main over generated shapes: answers change only where the fraction's own x is above ½.
- Mutants caught: the near-one route off, either odd level formed by subtraction, either Lentz step formed directly.

## Scope

- The power-series route for a small 1 − x with a large shape (`SERIES_SHAPE`, `SERIES_REACH`) subtracts from 1 and
  now loses more than the fraction would there; left to #187, measured on its own.
- On the upper side close to the turning point, 1 − (front · F / b) cancels when the answer is small; that is the
  subtraction, not the fraction, and it is main's.
- A second shape near the largest double stays #NUM! as on main (#176).
