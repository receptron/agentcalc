# fix: polish a subnormal t-quantile target at its scale, and the closed-form critical value (#470, part of #469, #151)

## Problem

- #470: at a fractional ν, a tail below the smallest normal double is worked at a power-of-two scale, but the pair
  residual (`measureRatioExcess`) only read targets at scale 1. So such a root was never polished, and whether it was
  past the largest double was read from the rounded measure. That read the wrong side by the largest double.
- #469 (the subnormal-scale bullet): `T.INV.2T` chose its scale from the rounded half `p / 2`. A p just below twice
  the smallest normal double has a half that rounds up to the smallest normal and was worked unscaled and unpolished,
  so it came out of order with the next p.
- #469 (the crossover bullet): a critical value from the linear closed form was not polished, while the search's
  just above it was. The two routes met out of order.

## Change

- `measureRatioExcess(t, ν, scaled, falling, scale)`:
  - The own-series ratio adds ln(scale) in the log front.
  - The complement branch multiplies (other − ½) by the scale, which is exact for a power of two.
  - The error scale is ½·scale/scaled.
- `PairTarget {scaled, scale}` is carried through `rootStep`, `pairRootShare`, `certainPairRootShare` and
  `polishedStudentRoot`. `readsPairResidual` accepts any scale ≥ 1 with a normal scaled target.
- `studentTwoTailQuantile`: scales whenever p is below twice the smallest normal double.
- `criticalOfLevel`: polishes the closed form's t on the mass at the level's scale.

## Left for later (#469)

- The capped search's answer for a root past its cap is the search's last point below the cap, so adjacent tails can
  come out of order there. Answering the cap itself changes POWER.TTEST and BAYES.NORMAL's capped callers, which
  makes it a separate change.

## Tests

- Fixture groups `scaledTargets`, `closedFormCriticals` and `pastBracketTails`, from the mpmath generator:
  - The engine equals mpmath exactly for the first two.
  - The #151 tails keep their uncapped roots.
- Order sweeps across the smallest normal double (one and two tails) and across the closed-form crossover.
- A scaled normal target's residual equals the unscaled one within the residual's error bound.
- Reverting either the two-tail scale or the closed-form polish turns its tests red.
