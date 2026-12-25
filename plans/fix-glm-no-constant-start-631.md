# fix: a GLM without a constant starts inside the range in any units (#631)

## Problem

IRLS's first step from the family's starting means can put a mean exactly on the edge of the range; for a binomial
identity fit without a constant, #631's rows give (0, 1/3) exactly in real arithmetic, which puts a mean on 0. With a
constant column that step is halved back toward the constant-only fit, which is inside the range; without one there
was nothing to halve toward, so only a rounding error in the right direction let the fit start, and the answer was
`#NUM!` or a fit depending on the units of x.

## Fix

`constantFit` in `glm-math.ts`: without a constant column, the start to halve toward is the columns' weighted
least-squares fit to the constant predictor at the average, link(ȳ). It scales with each column's units, so the
halving, and with it the verdict, does not depend on them. It is used, as the constant-only fit is, only where all its
means are inside the range; otherwise the answer is `#NUM!` as before.

## Verification

- `test_glmUnits.ts`: #631's rows fit their maximum (1/(8s), 1/4) at every edge scale and more (red on main).
- The GLM suites are otherwise unchanged; this path is reached only where the first step leaves the range and there
  is no constant column, which was `#NUM!` before.
