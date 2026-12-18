# fix: NORM.INV answers #NUM! where its answer is finite (#310)

## Problem

`NORM.INV` (and its alias `NORMINV`) computed `mean + sd · z` with the product first. Where `sd · z` overflows but a
mean of the opposite sign brings the sum back below the largest double, the product's infinity made the answer
`#NUM!`: `=NORM.INV(0.01,1E308,1E308)` and `=NORM.INV(0.99,-1E308,1E308)`.

`DIST`'s `"ppf"` has the same rule, `loc + scale · y`, shared by every family, and the same overflow:
`=DIST("norm",0.01,{1E308,1E308},"ppf")` was `#NUM!`.

## Fix

A pure file, `src/engine/functions/location-scale-math.ts`, with `locationPlusScaled(location, scale, z)`:
`location + scale · z` where the product is finite, and twice `location / 2 + (scale / 2) · z` only where it is not.
Where the product overflows, scale is far above the subnormal range, so halving it is exact and the halved sum is the
same rounding as the sum with an unbounded exponent; doubling it is exact or overflows, the latter exactly where the
answer is past the largest double. A location small enough for its halving to round is below a unit of the product.

`NORM.INV` and `DIST`'s `"ppf"` route through it; the argument checks stay where they are. An infinite `z` (a support's
end) gives the same infinity on either path.

## Scope

Fixed: `NORM.INV` / `NORMINV`, and `DIST`'s `"ppf"` for every family whose standardized quantile is finite.

Left:

- `LOGNORM.INV`, `exp(mean + sd · z)`: wherever `sd · z` overflows, the exponent can only come back within `exp`'s
  finite range through a cancellation at the largest double's spacing, which `z`'s own rounding already exceeds; the
  answer there is not determined by the doubles, and `exp` of the infinite sum (0 or overflow) is as good as any.
- `DIST`'s t `"ppf"` where the scaled reach itself is past the largest double: unchanged, as #183 documented.
- `normalQuantile`'s own accuracy (#311).
- The ARIMA and ETS forecast bounds (`mean ± quantile · error`): the critical value is a fixed small number, so the
  product overflows only where the error itself is near the largest double.

## Limits

- Overflow edge: the decision between a finite answer and `#NUM!` is only as exact as `normalQuantile`, which carries a
  few units of error of its own (#311). Within that many units of the largest double, scaled by sd, the answer may be
  `#NUM!` or one of the largest doubles either way. Measured against mpmath; not made exact.

## Verification

- Differential: main's `normInv` and fit-family `quantile` copied into a scratch harness, run beside the new code over
  generated p (ordinary, tiny, near 1), mean and sd (tiny to ±largest), compared with `Object.is`; every changed answer
  must be one where main was not finite.
- References from mpmath in `tests/tools/generate_inverse_subnormal_target_reference.py`.
- Tests: both issue formulas, `DIST`'s norm ppf, the boundary where the product just overflows, an answer past the
  largest double still `#NUM!`, the error cases unchanged (p of 0 or 1, sd ≤ 0), and unit tests of the pure function in
  both directions. The suite fails when any one part of the fix is reverted.
