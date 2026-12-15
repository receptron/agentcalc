# Fix: the gamma tail rounded twice in the subnormal range (#115)

## Problem

`=CHISQ.DIST.RT(1490.2666015625,2)` answers `5e-324`. The true tail, exp(−745.13330078125), is just under
half the smallest subnormal, so the correctly rounded answer is 0 (scipy's `chi2.sf` gives 0).

`upperGammaFraction` multiplies `Math.exp(logFront)` by the continued fraction. When the product is
subnormal, the exponential is rounded to a subnormal first (with few significant bits) and the product is
rounded again. Here the first rounding lands a little high and the second rounds up to the smallest
subnormal. `lowerGammaSeries` has the same shape: a series sum times an exponential front.

## Fix

`timesExp(factor, logFront)` in `special-functions.ts`:

- If the plain product is normal, return it unchanged; nothing outside the subnormal range changes.
- Otherwise form the product 2^SUBNORMAL_SHIFT_BITS higher, where it is normal: e^(logFront + k·ln 2), with
  ln 2 split into a high part whose multiples are exact and a low part applied as a separate factor. Then
  scale by 2^−k, which is exact except for the one rounding into the subnormals.

Both `upperGammaFraction` and `lowerGammaSeries` go through it.

## Verification

- `tests/engine/test_gammaSubnormalTail.ts`, with references from
  `tests/tools/generate_gamma_subnormal_reference.py` (mpmath): tails drawn log-uniformly over the
  subnormal range for several shapes, plus the issue's case. The issue's formula is checked exactly.
  Removing the lift or the low-part correction turns the suite red.
- Against mpmath over generated subnormal tails (upper and lower), the old and new answers agree in most
  cases and differ by a unit either way elsewhere; the new code has no larger error than the old one.
  A version that used `Math.LN2` without the split was measurably worse near the normal boundary, so the
  split stays.

## Out of scope

Other functions that multiply an exponential front into a subnormal result (the beta tails' fronts,
`scaledErfc`) are not changed here.
