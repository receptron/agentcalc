# fix: VAR.PARAM and CVAR's parametric method answer #NUM! where spread times the quantile overflows (#315)

## Problem

`VAR.PARAM` computes `mean + spread · z`, z the normal quantile at the tail α = 1 − confidence, with the product
first; `CVAR`'s `"parametric"` method computes `mean − (spread · φ(z)) / α`. Where the scaled term overflows but the
mean brings the answer back below the largest double, the term's infinity made the answer `#NUM!`:
`=VAR.PARAM({0,1.5E308},0.975)` and `=CVAR({0,1.5E308},0.975,"parametric")`. This is the rule #310 fixed for
`NORM.INV`.

## Fix

- `parametricVar` routes `mean + spread · z` through `locationPlusScaled` (`location-scale-math.ts`).
- Non-finite fits answer as main: where the fitted mean or spread is not finite, both functions keep main's plain
  expression at every confidence; the fit's own overflow is #319's.
- `CVAR`'s parametric method moves to a pure file, `normal-shortfall-math.ts`: `mean − (spread · φ(z)) / α` as written
  where that term is finite, bit for bit; where it overflows, `sumOfProducts(mean, [spread], [−(φ(z) / α)])`, so the
  factor φ(z) / α is rounded once (on top of φ's and z's own error) and the sum is rounded once. Not
  `locationPlusScaled`: `spread · (φ(z) / α)` can round to the largest double where `(spread · φ(z)) / α` overflows,
  and its finite-product path would then round the sum twice, in either direction.

## Scope

Fixed: `VAR.PARAM`, `CVAR`'s `"parametric"` method, for a finite fitted mean and spread.

Left:

- The fit's mean is `sampleMean`, a plain sum: where the returns' sum overflows (`{1E308,1.7E308}`) the mean is
  infinite and both functions are `#NUM!` though the answer is finite. A separate step (#319).
- The spread is `sampleStdev` through `overflowSafe`, which still answers Infinity where the spread itself is past the
  largest double (`{-1.5E308,1.5E308}`): `VAR.PARAM` at 0.6 and `CVAR` at 0.5 are `#NUM!` though their answers are
  finite. Goes with #319; such a fit answers as main, `#NUM!` here at every confidence, 0.5 included.
- `normalQuantile`'s own accuracy (#311).

## Limits

- Overflow edge: where the scaled term overflows, the answer is the exact sum of the engine's own mean, spread and z
  (for CVAR, its rounded factor) rounded once, and so is the finite-or-`#NUM!` decision; held to an exact BigInt
  oracle of those doubles. Where the term is finite, the answer is main's expression, rounded twice, so within about
  one unit of the largest double it can be `#NUM!` where the exact sum is not, as on main.
  Against the true answer, the rounding of the fitted spread, of z (the nearest double since #311) and of the CVAR
  factor leaves the decision within a few units of the largest double to go either way in the cases checked; outside the range #311 targets (p in [1e-5, 1 − 1e-5]) the margin can be wider, and even a correctly rounded z
  is amplified through φ(z)/α there (`=CVAR({0,3.86357739570285E307},0.999999999999574,"parametric")` is finite though the answer is about a dozen units past it). Kept as a tolerance; one such
  CVAR is pinned as a labelled engine snapshot. Away from the edge the answers match mpmath to z's error.

## Verification

- Differential: main's `parametricVar` and `conditionalVar` copied into a scratch harness, run beside the new code over
  generated ordinary, huge and near-edge series, compared with `Object.is`; every changed answer must be one where main
  was not finite with a finite fit, every answer with a non-finite fit must equal main's, and every overflowing term of
  a finite fit is checked against the exact oracle.
- References from mpmath in `tests/tools/generate_inverse_subnormal_target_reference.py`, its normal quantile signed
  on either side of ½ and α the double the engine forms.
- Tests distinguish the observable regressions and the named shortcuts, each by the test named here:
  - the plain product restored in either function: the mpmath references and the exact-oracle rows;
  - a halved sum (VAR at 1.3E308) or CVAR regrouped through `locationPlusScaled` (the two boundary rows): the
    exact-oracle rows;
  - the sum rounded once where the term is finite: the finite-branch tests over the ordinary series;
  - VAR's non-finite-fit guard removed: the symmetric infinite-spread pair at 0.5;
  - CVAR's non-finite-fit guard removed: only the unit check of an infinite mean, since at the formula level
    `sumOfProducts`' fallback for a non-finite input gives the same `#NUM!`;
  - a result clamped to the largest double: the past-the-largest-double tests.
