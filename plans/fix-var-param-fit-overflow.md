# fix: VAR.PARAM and CVAR's parametric method answer #NUM! where the normal fit itself overflows (#319)

## Problem

#315 kept `mean + spread · z` and `mean − spread · φ(z) / α` finite where only the scaled term overflows, and left a
fit that is not finite answering as before. The fit itself can overflow with a finite answer:

- The mean is `sampleMean`, a plain sum: `=VAR.PARAM({1E308,1.7E308},0.99)` sums past the largest double, so the mean
  is infinite and the answer `#NUM!`, though it is finite.
- The spread is `sampleStdev`, which `overflowSafe` already rescues from an overflowing sum of squares, but whose value
  can itself be past the largest double: `{-1.5E308,1.5E308}` has a spread past the largest double, so
  `=VAR.PARAM({-1.5E308,1.5E308},0.6)` and `=CVAR({-1.5E308,1.5E308},0.5,"parametric")` are `#NUM!` though both are
  finite (at 0.5, z is 0 and VAR is the mean).

## Fix

- Mean: `overflowFreeMean` (new, `overflow-free-mean-math.ts`). It keeps `sampleMean` wherever that is finite or a
  return is not, so every finite mean is unchanged. Where the plain sum of finite returns overflows, the sum is taken
  exactly by `dyadicScaledSum` and rounded once to 53 bits as mantissa · 2^exponent, the mantissa divided by n, and the
  power restored. Not `overflowSafe`'s rescaling: dividing by the largest magnitude rounds each return first, so returns
  that cancel can lose every digit of the mean (`{1E308,1E308,5,-1E308,-1E308}` gave 0, its mean being 1). Not
  `computeAverage`: its subnormal flush and empty-series error are AVERAGE's, not this fit's.
- Spread: `scaledSampleStdev` (new, `scaled-spread-math.ts`) carries the spread as a `ScaledNumber`. Exponent 0 is the
  plain `sampleStdev`, kept wherever it is finite or a return is not; where it overflows over finite returns, it is the
  spread of the returns shifted down by their largest power of two (`scaleExponent`), which is exact, with that power
  carried apart.
- Sum: a shifted spread goes through `locationPlusScaledNumber` (`location-scale-math.ts`): `sumOfProducts(mean,
[mantissa · 2^h], [factor · 2^(e − h)])`, h half the exponent, so the power is applied once inside the exact sum. This is
  exact only for an exponent in [0, 1024] and a mantissa and factor each 0 or of magnitude in [2^-510, 2^510], which the
  fit meets: an overflowing spread needs a return past the largest double over √2, so the exponent is 1023, the shifted
  returns lie below 2 in magnitude, and a rounded tail strictly between 0 and 1 keeps |z| and φ(z) / α within those bounds. VAR's factor is z; CVAR's is `−(φ(z) / α)`, #315's overflow-branch factor.
- A spread at exponent 0 takes #315's paths unchanged: `locationPlusScaled` / `normalShortfall` for a finite fit, the
  plain sum for a non-finite one (now only a fit over a non-finite return).

## Scope

Fixed: `VAR.PARAM` and `CVAR`'s `"parametric"` method, for any series of finite returns, for the tail 1 − confidence as
rounded and the engine's rounded fit and factor: within a fraction of a unit of the largest double, the finite-or-`#NUM!`
decision follows those roundings, not the exact answer's.

Left:

- `SHARPE` divides the same plain-sum mean by the spread, so `=SHARPE({1E308,1.7E308},0,1)` is `#NUM!` though the ratio
  is small; `SORTINO` squares the shortfalls the same way. A separate issue.
- `normalQuantile`'s own accuracy (#311).
- A confidence so small that 1 − confidence rounds to 1 or loses the tail's digits, which every fit takes as rounded,
  as on main (#325).

## Limits

- An overflowing mean is the exact sum rounded once, then divided and rounded once: like a plain mean whose sum did not
  round on the way. Only a mean among the subnormals would round a third time, when its power is restored.
- A shifted spread is the engine's own spread at that power: shifting is exact, except that a return far below the
  largest one can lose its bits in the subnormals, below any digit of the spread.
- The answer is the exact sum of the engine's mean, shifted spread and factor rounded once, as #315's overflow branch.
  Against mpmath it carries z's and the spread's own error, multiplied where the mean cancels most of the scaled term
  (`=CVAR({1E308,1.7E308},0.99,"parametric")`, by as much as in its unscaled twin `{1E307,1.7E307}`).

## Verification

- Differential: main's `risk-metrics-math.ts` copied into a scratch harness, run beside the new code over generated
  series (near-largest values of both signs, wide magnitudes, subnormals, zeros, non-finite values, short series)
  and confidences (bounds, ½ and its neighbours, the tails), compared with `Object.is` and errors as strings. Every
  answer finite on main must be unchanged; every change must be on a fit that overflowed over finite returns; every
  shifted-spread answer is held to the exact BigInt oracle in `tests/engine/exactDyadic.ts`.
- References from mpmath in `tests/tools/generate_inverse_subnormal_target_reference.py` (`RISK_FIT_OVERFLOW_CASES`),
  pinned in `tests/engine/test_normalShortfall.ts`, with the exact-oracle rows and the unit tests of
  `scaledSampleStdev` and `locationPlusScaledNumber` in `tests/engine/test_scaledSpread.ts`.
- Each listed reversion failed at least one test: the plain mean restored, `overflowSafe`'s rescaled mean restored, the
  spread's shift dropped, the shifted product rounded before the sum, the power split wrongly, and either function sent
  down #315's path for a shifted spread. The permutation pins are mpmath means of the binary inputs, and the
  exact-oracle rows take the mean from `exactMean` in `tests/engine/exactDyadic.ts`, not from the engine.
