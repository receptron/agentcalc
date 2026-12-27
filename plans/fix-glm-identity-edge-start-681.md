# Fix: GLM's identity fits without a constant start inside where the projection is on the edge (#681)

## Problem

A binomial or Poisson identity fit without a constant column starts IRLS from its first step, or, where that leaves
the range, halves back toward the columns' weighted least-squares projection of the constant predictor. Where that
projection is itself on the range's edge (#681's rows at s = 1: the projection is `[0, 1/4]`, the first row's mean 0),
`clearlyInside` refuses it and the fit answers #NUM!, while at s = 1e6 the same data fits. The maximum is inside:
`(√2/12)/s` and `(2 − √2)/4`.

## Change

Codex's recommendation on the issue: a start with every mean positive exists exactly where some coefficients make
every mean positive, and for an identity link that is the feasibility problem `Ad ≥ 1` (A the design in units of each
column's largest entry).

- `glm-positive-start-math.ts` (new, pure): `positiveStart(design, largestMean, reserve)` finds d with `Ad ≥ 1` and
  every row's terms `Σ|Aᵢⱼdⱼ|` at most (1 − reserve)/√ε (auxiliary bounds u ≥ |d|), with `feasibleStart` (QUADPROG's
  feasibility search). It then scales d so the largest mean is `largestMean` and maps it back to the columns' units.
  It is null where there is no such point, or where the coefficients would not be finite or a mean would not be
  positive.
- `startAnchor` searches with a reserve of a sixty-fourth, then a sliver, and takes the first start `clearlyInside`
  accepts. So a start clearing the √ε margin is found wherever one clears it by more than the sliver.
- The largest mean is a half for binomial and the outcomes' average for Poisson, so a start at counts far past 1 is at
  their scale.
- `glm-math.ts` `startAnchor`: for a concave fit (binomial or Poisson identity) without a constant, the projection is
  kept where it is clearly inside; otherwise the anchor is `positiveStart`'s point. Only inputs that answered #NUM!
  before take the new anchor; `interiorFit`, the covariance and the acceptance rules are unchanged.

## Tests

`test_glmNoConstantStart.ts`:

- #681's rows at every scale in the issue (including negative, `1e±300` and `1e6`): s·slope and the z coefficient
  against the closed forms, and the standard errors against the unit fit's. The old test pinned #NUM! here.
- The Poisson identity fit on the same rows: both coefficients a quarter (each score is 1/coefficient − 4).
- Still #NUM!: rows whose maximum is on the edge, and opposite rows no coefficients make positive.
- Codex's narrow-margin rows (fit at three tiny row sizes, the smallest clearing the margin by under a hundredth) and #681's rows with counts of 2^80 under Poisson (both
  coefficients 2^78).
- `positiveStart`: every mean positive with the largest a half in any column units; null for infeasible designs, a
  zero row, no rows or columns, coefficients that would not be finite, and a finite coefficient mapping back to a zero
  mean.
