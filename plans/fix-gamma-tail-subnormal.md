# Fix: the gamma tail rounded twice in the subnormal range (#115)

## Problem

`=CHISQ.DIST.RT(1490.2666015625,2)` answers `5e-324`. The true tail, exp(−745.13330078125), is just under
half the smallest subnormal, so the correctly rounded answer is 0 (scipy's `chi2.sf` gives 0).

`upperGammaFraction` multiplies `Math.exp(logFront)` by the continued fraction. Where the exponential is itself
subnormal it has been rounded with few significant bits, and the product is rounded again. Here the first
rounding lands a little high and the second rounds up to the smallest subnormal. A product that is subnormal
only because a normal exponential was multiplied by a small factor is rounded once and is not affected.
`lowerGammaSeries` has the same shape: a series sum times an exponential front.

## Fix

`timesExp(factor, logFront)` in `special-functions.ts` returns the plain product unless all of these hold:

- the product is below the smallest normal in magnitude, rounded zero included, so a normal answer is never
  recomputed;
- the exponential is below the smallest normal, rounded zero included, so it has been rounded early;
- the factor is not 1, so there is a second rounding at all;
- the lift's estimated error, a few ulps of the product, is below the plain product's early rounding, half a unit
  times the factor. Near the normal boundary it is not, and the plain product is kept.

The lift forms the product 2^SUBNORMAL_SHIFT_BITS higher, where it is normal: e^(logFront + k·ln 2), with ln 2
split into a high part whose multiples add to the exponent exactly and a low part applied as a separate factor.
Then it scales by 2^−k, so the only rounding into the subnormals is the last one. A tail far enough below the
smallest subnormal still rounds to 0.

Both `upperGammaFraction` and `lowerGammaSeries` go through it.

## Verification

- `tests/engine/test_gammaSubnormalTail.ts`, with references from
  `tests/tools/generate_gamma_subnormal_reference.py` (mpmath, rounded once on the subnormal grid): Q and P
  for tails drawn log-uniformly over the subnormal range for several shapes, plus the issue's case. A case
  whose true tail is clear of a halfway point must be the correctly rounded value; the rest are held to a
  unit and a relative tolerance. The issue's formula is checked exactly.
- The test also pins answers near the normal boundary (shapes near 1, and a normal product) to the plain
  product, and a complement of P that must stay at 0 rather than go negative.
- Against mpmath over generated subnormal tails, densest near the normal boundary and including shapes near
  1, old and new agree in most cases. Where they differ the new answer is more often the closer one, and it
  is never worse by more than a unit. Three earlier versions were measurably worse and were dropped: one using
  `Math.LN2` without the split, one lifting every subnormal product, and one lifting wherever the exponential
  was subnormal.

## Out of scope

Other functions that multiply an exponential front into a subnormal result (the beta tails' fronts,
`scaledErfc`) are not changed here.
