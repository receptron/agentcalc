# fix: polish a subnormal t-quantile target at its scale, and the closed-form critical value (#470, part of #469, #151)

## Problem

- #470: at a fractional ν, a tail below the smallest normal double is worked at a power-of-two scale, but the pair
  residual (`measureRatioExcess`) only read targets at scale 1. So such a root was never polished, and whether it was
  past the largest double was read from the rounded measure. That read the wrong side by the largest double.
- #469 (the subnormal-scale bullet): the internal two-tailed helper chose its scale from p, leaving a normal p with
  a subnormal half unscaled. A p just below twice the smallest normal double has a half that rounds up to the smallest
  normal, so it was worked unpolished and came out of order with the next p.
- #469 (the crossover bullet): a critical value from the linear closed form was not polished, while the search's
  just above it was. The two routes met out of order.

## Change

- `measureRatioExcess(t, ν, scaled, falling, scale)`:
  - The own-series ratio adds ln(scale) in the log front.
  - The complement branch multiplies (other − ½) by the scale, which is exact for a power of two.
  - The error scale is ½·scale/scaled.
- `PairTarget {scaled, scale}` is carried through `rootStep`, `pairRootShare`, `certainPairRootShare` and
  `polishedStudentRoot`. `readsPairResidual` accepts any scale ≥ 1 with a normal scaled target.
- `studentTwoTailQuantile`: where the root is polished (2^-26 ≤ ν < 1), scales whenever p is below twice the smallest
  normal double, so the half keeps its last bit. At other ν it keeps the scale of p itself, as before: there the
  scaled and unscaled searches are not polished, so the scaled half would come out of order with the next p.
- `studentReach`: at polished ν, a critical value the search finds past the largest double stays past it for any
  scale of at least 1, so DIST's t quantile at scale 1 is `#NUM!` there instead of a finite value from the logarithmic
  fallback. Above the polished range the search's verdict at its cap comes from a rounded tail, so the fallback stays.
- `criticalOfLevel`: polishes the closed form's t on the mass at the level's scale.
- `subnormalStudentCritical` divides the level by f(0) as the polished root reads it: the rounded f(0) over one plus
  the polish step at a power-of-two t where the mass is linear, where the step is the same at every t. A subnormal
  critical value then meets the polished normal ones in order.
- `upperCritical` and `twoTailCritical` carry, for a critical value past the largest double, the polish step from
  there toward the root (`upperShareFromLargest`, `twoTailShareFromLargest`, built on the same tail targets as the
  searches). Where that step is within 2^-30, `studentReach` answers scale·MAX·(1 + step), so a scaled root just past
  the largest double is mpmath's double or a neighbour. Farther out the logarithm stays, bounded below by the reach at that
  limit, so the two routes meet in order.
- The own-series ratio's sign-only limit is e^680, so e^limit times the series sum stays inside the double-double
  splitter's range.

## Left for later (#469)

- The capped search's answer for a root past its cap is the search's last point below the cap, so adjacent tails can
  come out of order there. Answering the cap itself changes POWER.TTEST and BAYES.NORMAL's capped callers, which
  makes it a separate change.
- At ν outside the polished range, the one tail's search at a subnormal q (scaled) and at the smallest normal q
  (unscaled) can come out of order. Main does the same, and neither answer is polished there.

## Tests

- Fixture groups `scaledTargets`, `closedFormCriticals` and `pastBracketTails`, from the mpmath generator:
  - The engine equals mpmath exactly for the first two.
  - The #151 tails keep their uncapped roots.
- Order sweeps across the smallest normal double (one tail at polished ν, two tails at polished and integer ν) and
  across the closed-form crossover.
- DIST's t quantile past the largest double at scale 1 is `#NUM!`, and finite at a scale that brings it back.
- A scaled normal target's residual equals the unscaled one within the residual's error bound.
- Fixture groups `scaledReaches` (DIST's scaled quantiles whose root is just past or below the largest double) and
  `posteriorLinearCriticals` (BAYES.NORMAL's adjacent levels where the linear critical value turns subnormal): the
  engine equals mpmath and keeps each pair in order. Reaches are walked across the polish step's limit for one and two
  tails at several scales.
- A scaled far residual whose ratio passes e^690 keeps a positive certain share.
- Reverting either the two-tail scale or the closed-form polish turns its tests red.
