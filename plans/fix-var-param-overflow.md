# fix: VAR.PARAM and CVAR's parametric method answer #NUM! where spread times the quantile overflows (#315)

## Problem

`VAR.PARAM` computes `mean + spread · z`, z the normal quantile at the tail α = 1 − confidence, with the product
first; `CVAR`'s `"parametric"` method computes `mean − (spread · φ(z)) / α`. Where the scaled term overflows but the
mean brings the answer back below the largest double, the term's infinity made the answer `#NUM!`:
`=VAR.PARAM({0,1.5E308},0.975)` and `=CVAR({0,1.5E308},0.975,"parametric")`. This is the rule #310 fixed for
`NORM.INV`.

## Fix

- `parametricVar` routes `mean + spread · z` through `locationPlusScaled` (`location-scale-math.ts`).
- `CVAR`'s parametric method moves to a pure file, `normal-shortfall-math.ts`: `mean − (spread · φ(z)) / α` as written
  where that term is finite, bit for bit; where it overflows, `locationPlusScaled(mean, spread, −(φ(z) / α))`, so the
  factor φ(z) / α is rounded once (on top of φ's and z's own error) and the sum is rounded once.

## Scope

Fixed: `VAR.PARAM`, `CVAR`'s `"parametric"` method. The spread is the sample standard deviation through
`overflowSafe`, so it does not overflow on its own.

Left:

- The fit's mean is `sampleMean`, a plain sum: where the returns' sum overflows (`{1E308,1.7E308}`) the mean is
  infinite and both functions are `#NUM!` though the answer is finite. A separate step, reported for its own issue.
- `normalQuantile`'s own accuracy (#311).

## Limits

- Overflow edge: for the engine's own mean, spread and z (and, for CVAR, its rounded factor), the answer is the exact
  sum rounded once, and so is the finite-or-`#NUM!` decision; measured against mpmath with those parts taken as exact.
  Against the true z, z's own error (#311), scaled by the spread and for CVAR through φ, leaves the decision within a
  few dozen units of the largest double to go either way. Kept as a tolerance; one such CVAR is pinned as a labelled
  engine snapshot. Away from the edge the answers match mpmath to z's error.

## Verification

- Differential: main's `parametricVar` and `conditionalVar` copied into a scratch harness, run beside the new code over
  generated ordinary and huge series, compared with `Object.is`; every changed answer must be one where main was not
  finite.
- References from mpmath in `tests/tools/generate_inverse_subnormal_target_reference.py`.
- Tests: both issue formulas, a cancelling mean, an answer past the largest double still `#NUM!`, ordinary answers
  unchanged, unit tests of the pure function both ways; each test fails when its part of the fix is reverted.
