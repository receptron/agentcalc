# fix: GLM's fit does not depend on an x's units (#535)

## Problem

`logitDesign` rescaled a GLM column only near the ends of the double range, and IRLS's step test (`settled`)
compares each coefficient step with the coefficient's own size or 1, so a large-magnitude x stopped the fit early.
#511 fixed LOGIT by working every column near 1; GLM was left out because doing the same flipped a pinned
negative binomial identity fit from `#NUM!` to a finite answer: its maximum puts a mean exactly on the family's
edge, and only rounding decided which side it landed.

## Change

- glm.ts passes `nearOneExponent` to `logitDesign`, for every family, so the fix covers GLM's share of #545 too.
- glm-edge-math.ts (pure): `stationary`. Inside the family's range the maximum is where the score Xᵀa(y − μ)
  vanishes, a = w / (V(μ)·g′(μ)); a maximum on the edge leaves a score of about one row's share however close IRLS
  settles. Each coefficient's score is measured against the same sum with y − μ replaced by the room each has (y's
  and μ's distances from the edge, plus their rounding), so the test is unit-free, works at either edge, does not
  vanish for a perfect fit, and ignores coefficients a row does not hold. The first version measured the mean's
  distance from the edge against the predictor's rounding; review showed IRLS can settle a true edge maximum far
  outside that, and that an unrelated coefficient moved the bound.
- glm-families.ts: each bounded family gives its `edgeDistance` (|μ| for the positive families, min(μ, 1 − μ) for
  the binomial); the Gaussian has none and is not tested. `fitGlm` answers `#NUM!` when the fit is not stationary.

## Scope

POISSON.REG, MNLOGIT, ORDLOGIT and COXPH keep their own fits and stay with #545.

## Verification

- tests/engine/test_glmUnits.ts: the binomial strata's slope ln 2 / s, and the other families' slope and error
  times s, at scales from small to large; the edge fit `#NUM!` at every scale; Codex's edge maxima (Poisson and binomial identity, a zero intercept) `#NUM!` at every scale, a nearby interior fit unit-free, groups an absent coefficient does not reach fitted at two scales; `stationary` through each family's own parts.
- Differential against main over generated ordinary-unit GLM fits of every family and link: no answer moved past a
  relative 1e-6. The `#NUM!` changes are a binomial identity fit main answered with a mean just below 1 (an edge
  maximum), and a fit that converges so slowly it settles only near IRLS's iteration limit, which main also answers
  in some units and not others.
- Interior fits leave a score share many orders below `STATIONARY_SHARE`; edge maxima leave about one row's share.
- Reverting the column rule turns the units tests red; dropping the stationarity test, the binomial's upper edge, or
  the room's edge distances each turns a test red.
