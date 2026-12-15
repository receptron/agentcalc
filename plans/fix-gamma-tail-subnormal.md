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

- If e^logFront is normal, or the factor is 1, the plain product is rounded once already; return it.
- Otherwise e^logFront has been rounded into the subnormals with few significant bits. Form the product
  2^SUBNORMAL_SHIFT_BITS higher instead, where it is normal: e^(logFront + k·ln 2), with ln 2 split into a
  high part whose multiples add to the exponent exactly and a low part applied as a separate factor. Then
  scale by 2^−k, so the only rounding into the subnormals is the last one.

A product far enough below the smallest subnormal still rounds to 0, as it should. The lift is not taken
where it is not needed, because its extra roundings in the normal range can cost a unit near the normal
boundary.

Both `upperGammaFraction` and `lowerGammaSeries` go through it.

## Verification

- `tests/engine/test_gammaSubnormalTail.ts`, with references from
  `tests/tools/generate_gamma_subnormal_reference.py` (mpmath, rounded once on the subnormal grid): Q and P
  for tails drawn log-uniformly over the subnormal range for several shapes, plus the issue's case. A case
  whose true tail is clear of a halfway point must be the correctly rounded value; the rest are held to a
  unit and a relative tolerance. The issue's formula is checked exactly.
- Against mpmath over generated subnormal tails, densest near the normal boundary, old and new agree in
  most cases. Where they differ the new answer is more often the closer one, and it is never worse by
  more than a unit. A version using `Math.LN2` without the split, and one that lifted every subnormal
  product, were measurably worse near the boundary.

## Out of scope

Other functions that multiply an exponential front into a subnormal result (the beta tails' fronts,
`scaledErfc`) are not changed here.
