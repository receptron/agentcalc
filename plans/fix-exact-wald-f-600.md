# Robust Wald F from the exact scores (#600)

## Problem

Where a robust covariance comes from the exact scores (#525, #595), the Wald F still inverted the doubles'
covariance. A tested block whose scores are singular rounds to a matrix that may or may not invert, so the F was a
huge or negative number in one column order and `#NUM!` in another (the PANELOLS, singleton-cluster and HC0
reproductions in the issue).

## Design (agreed with Codex on the issue)

- The covariance is c · 2^w · P·G·P / q², with G = Σᵢ aᵢ·Qᵢ·Qᵢᵀ over the score rows' whole-number numerators Q.
  The tested block is singular exactly when G is; `#NUM!` then.
- Otherwise bᵀV⁻¹b = q²·2^(2m − w)·vᵀadj(G)v / (c·det(G)·B²), from a fraction-free elimination, rounded once.
- b is the fit's exact coefficients where the scores came from a refit (refit, weighted, PANELOLS, IV2SLS), the
  doubles read as dyadics where the residuals were given.
- c is every factor the covariance is multiplied by: cluster's and HAC's corrections, PANELOLS's n over its
  effective count, DID's factor (DID reports no F). HC1's n/df and HC2's and HC3's leverage weights are row weights, read exactly.
- Own work budget; past it, and wherever no exact scores exist, the doubles' F as before.

## Changes

- `exact-wald-math.ts`: `exactWaldF`.
- `exact-scores-math.ts`: the refit also returns its exact coefficients; the score numerators are exposed before
  rounding. The rounded scores are unchanged (differential against the previous file over generated inputs).
- `panel-exact-scores-math.ts`, `iv-exact-scores-math.ts`: carry the exact coefficients.
- `wald-covariance-math.ts`: a covariance carries its `ExactWald`; scaling multiplies its factor.
- `robust-covariance-math.ts`, `cluster-hac-covariance-math.ts`: attach it; `waldF` tries it first.

## Tests

`tests/engine/test_exactWald.ts`: the issue's reproductions, Codex's near-singular case with the exact
coefficients, HC2 and HC3 there, unit and order invariance per rule (cluster included), a subnormal F, the doubles' F
past the budget, and the helper's arithmetic.

## Left out

Designs past the work budget, which keep the doubles' F: #643. IV2SLS's χ² is the exact F times the tested count, so it is not rounded once.
