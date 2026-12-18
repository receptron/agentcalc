# fix: NORM.INV answers #NUM! where its answer is finite (#310)

## Problem

`NORM.INV` (and its alias `NORMINV`) computed `mean + sd · z` with the product first. Where `sd · z` overflows but a
mean of the opposite sign brings the sum back below the largest double, the product's infinity made the answer
`#NUM!`: `=NORM.INV(0.01,1E308,1E308)` and `=NORM.INV(0.99,-1E308,1E308)`.

`DIST`'s `"ppf"` has the same rule, `loc + scale · y`, shared by every family, and the same overflow:
`=DIST("norm",0.01,{1E308,1E308},"ppf")` was `#NUM!`.

## Fix

A pure file, `src/engine/functions/location-scale-math.ts`, with `locationPlusScaled(location, scale, z)`:
`location + scale · z` where the product is finite or `z` is not, and twice `location / 2 + (scale / 2) · z` only
where a finite `z`'s product overflows. There scale is far above the subnormal range, so halving it is exact and the
halved sum rounds as the plain sum would with an unbounded exponent: the product, then the sum, each rounded once.
Doubling that is exact or overflows. A location small enough for its halving to round is below a unit of the product.

`NORM.INV` and `DIST`'s `"ppf"` route through it; the argument checks stay where they are. An infinite `z` (a support's
end) keeps the plain sum, as on main: at the smallest scale, halving would make it 0 · ∞ and NaN.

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

- Overflow edge: the decision between a finite answer and `#NUM!` is subject to two errors, and is kept as a tolerance
  rather than rechecked exactly. First, the rounding of `scale · z / 2` before the sum: even with an exact `z` (as
  truncnorm's `"ppf"` at q = 1), an answer within about a unit of the largest double may be `#NUM!` though it rounds to
  the largest double, or the largest double though it is past it, where main's `#NUM!` was right. Second,
  `normalQuantile`'s own error (#311), scaled by sd, which widens that band to a few dozen units for `NORM.INV`. Both
  measured against mpmath, the first with the engine's own `z` taken as exact; a finite answer is within a unit of the
  correctly rounded sum for that `z`. Pinned in both directions at what the engine gives, from the generator's
  `LOCATION_SCALE_EDGE_CASES`.

## Verification

- Differential: main's `normInv` and fit-family `quantile` copied into a scratch harness, run beside the new code over
  generated p (ordinary, tiny, near 1), mean and sd (tiny to ±largest), compared with `Object.is`; every changed answer
  must be one where main was not finite.
- References from mpmath in `tests/tools/generate_inverse_subnormal_target_reference.py`.
- Tests: both issue formulas, `DIST`'s norm ppf, the boundary where the product just overflows, an answer past the
  largest double still `#NUM!`, the edge pairs, a support's infinite ends at the smallest scale, the error cases
  unchanged (p of 0 or 1, sd ≤ 0), and unit tests of the pure function in both directions. The suite fails when any one part of the fix is reverted.
