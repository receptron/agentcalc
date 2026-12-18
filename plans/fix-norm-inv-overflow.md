# fix: NORM.INV answers #NUM! where its answer is finite (#310)

## Problem

`NORM.INV` (and its alias `NORMINV`) computed `mean + sd · z` with the product first. Where `sd · z` overflows but a
mean of the opposite sign brings the sum back below the largest double, the product's infinity made the answer
`#NUM!`: `=NORM.INV(0.01,1E308,1E308)` and `=NORM.INV(0.99,-1E308,1E308)`.

`DIST`'s `"ppf"` has the same rule, `loc + scale · y`, shared by every family, and the same overflow:
`=DIST("norm",0.01,{1E308,1E308},"ppf")` was `#NUM!`.

## Fix

A pure file, `src/engine/functions/location-scale-math.ts`, with `locationPlusScaled(location, scale, z)`:
`location + scale · z` where the product is finite or `z` is not, bit for bit as before, and only where a finite `z`'s
product overflows, the sum rounded once by the existing `sumOfProducts` (`exact-residual-math.ts`). That keeps the
product's error-free parts at a shared power of two and rounds only the answer, so a location that cancels the product
keeps the bits a rounded product would have lost, and the finite-or-overflow decision is that of the exact sum for the
given `z`. A halved sum, the first version, rounded the product before the sum: under cancellation the answer could
lose most of its digits.

`NORM.INV` and `DIST`'s `"ppf"` route through it; the argument checks stay where they are. An infinite `z` (a support's
end) keeps the plain sum, as on main.

## Scope

Fixed: `NORM.INV` / `NORMINV`, and `DIST`'s `"ppf"` for every family whose standardized quantile is finite.

Left:

- `LOGNORM.INV`, `exp(mean + sd · z)`: wherever `sd · z` overflows, the exponent can only come back within `exp`'s
  finite range through a cancellation at the largest double's spacing, which `z`'s own rounding already exceeds; the
  answer there is not determined by the doubles, and `exp` of the infinite sum (0 or overflow) is as good as any.
- `DIST`'s t `"ppf"` where its standardized quantile is NaN (past the largest double) and it falls back to
  `loc + scaledPpf(q, shapes, scale)`: that fallback is unchanged, as #183 documented. A t whose standardized quantile is
  finite goes through the new helper like every other family.
- `VAR.PARAM` and `CVAR`'s `"parametric"` method (`risk-metrics-math.ts`): the same rule, mean plus the sample spread
  times a normal factor, and the same overflow (`=VAR.PARAM({0,1.5E308},0.975)` is `#NUM!`); tracked separately.
- `normalQuantile`'s own accuracy (#311).
- The ARIMA and ETS forecast bounds (`mean ± quantile · error`): the critical value is a fixed small number, so the
  product overflows only where the error itself is near the largest double.

## Limits

- Overflow edge: for a given `z`, the answer is the exact `location + scale · z` rounded once, so where `z` is exact (as
  truncnorm's `"ppf"` at q = 1, its z the bound b) the answer and the finite-or-`#NUM!` decision match mpmath. What
  remains is `normalQuantile`'s own error (#311), scaled by sd: within a few dozen units of the largest double,
  `NORM.INV` may answer `#NUM!` or one of the largest doubles either way, and a finite answer there carries z's error
  in units of the result. Kept as a tolerance. Measured against mpmath with the engine's `z` taken as exact (the
  rounding alone) and with the true `z`. The NORM.INV pair is pinned as engine snapshots, labelled as such, since
  the generator's `LOCATION_SCALE_EDGE_CASES` give mpmath's values, which the engine does not reach there.

## Verification

- Differential: main's `normInv` and fit-family `quantile` copied into a scratch harness, run beside the new code over
  generated p (ordinary, tiny, near 1), mean and sd (tiny to ±largest), compared with `Object.is`; every changed answer
  must be one where main was not finite.
- References from mpmath in `tests/tools/generate_inverse_subnormal_target_reference.py`.
- Tests: both issue formulas, `DIST`'s norm ppf, the boundary where the product just overflows, an answer past the
  largest double still `#NUM!`, the edge pairs, a cancelling location, a support's infinite ends at the smallest scale, the error cases
  unchanged (p of 0 or 1, sd ≤ 0), and unit tests of the pure function in both directions. The suite fails when any one part of the fix is reverted.
