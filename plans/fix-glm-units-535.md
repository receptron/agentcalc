# fix: GLM's fit does not depend on an x's units (#535)

## Problem

`logitDesign` rescaled a GLM column only near the ends of the double range, and IRLS's step test (`settled`)
compares each coefficient step with the coefficient's own size or 1, so a large-magnitude x stopped the fit early.
#511 fixed LOGIT by working every column near 1; GLM was left out because doing the same flipped a pinned
negative binomial identity fit from `#NUM!` to a finite answer: its maximum puts a mean exactly on the family's
edge, and only rounding decided which side it landed.

## Change

- glm.ts passes `nearOneExponent` to `logitDesign`, for every family, so the fix covers GLM's share of #545 too.
- glm-edge-math.ts (pure): `onEdge` reads a fitted mean as on its family's edge when its distance from the edge is
  within the linear predictor's rounding carried through the link (that rounding over g′(μ)). The predictor's
  rounding is one ulp per term of the largest coefficient times the row's entries, read on the scaled design, so it
  is the same in any units.
- glm-families.ts: each family gives its `edgeDistance` (μ for the positive families, min(μ, 1 − μ) for the binomial,
  none for the Gaussian). `fitGlm` answers `#NUM!` when a fitted mean is on the edge.

## Scope

POISSON.REG, MNLOGIT, ORDLOGIT and COXPH keep their own fits and stay with #545.

## Verification

- tests/engine/test_glmUnits.ts: the binomial strata's slope ln 2 / s, and the other families' slope and error
  times s, at scales from small to large; the edge fit `#NUM!` at every scale; `onEdge` in both directions.
- Differential against main over generated ordinary-unit GLM fits of every family and link (two seeds): no answer
  moved past a relative 1e-6 and no `#NUM!` changed side.
- Reverting the column rule turns the units tests red; disabling the edge rule turns test_glm's edge test red.
