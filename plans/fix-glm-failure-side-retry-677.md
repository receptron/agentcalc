# fix: GLM binomial identity retries the other side where its fitted means sit nearer their far edge (#677)

## Problem

`failureSide` picks the side a binomial identity GLM is fitted on from the observed shares: it fits on the failures
when some row is nearer all its trials than any row is to none. A row with no successes keeps the fit on the
successes, though the fitted means can still sit within one failure of 1, where 1 − μ keeps only a few bits.

`=GLM(A1:A3,B1:B3,"binomial","identity",FALSE,,,C1:C3)` on (successes, x, trials) rows (0, 1, 1), (N, 1, N),
(1, 1, 1) with N = 8E14 fits the mean 1 − 1/(N + 2). Main's standard error and Pearson χ² are far from the closed
forms √((N + 1)/(N + 2))/(N + 2) and N + 2, which the complemented input does give.

## Fix

- `glm-complement-math.ts`:
  - `complementedSide` gives the failures and the constant column wherever every row's trials less successes is
    exact and the design has a constant column. It allows rows without successes.
  - `failureSide` keeps its rule, now written as "some row has successes", then `complementedSide`, then the
    smallest-share rule. A differential run of the old and new `failureSide` over generated inputs gave no diffs.
  - `nearerFarEdge(means)`: the smallest 1 − μ is below the smallest μ.
- `glm.ts`:
  - `sideFit` fits one side.
  - `betterSide` fits the other side only where the first side's fitted means sit nearer their far edge, and takes it
    only where it fits and its own means do not. Otherwise the first fit stands, so every fit whose means are nearer
    0 keeps its answer.
  - Models other than binomial identity fit as before.

## Scope

- Only binomial identity GLM. `LOGIT` and `POISSON.REG` keep their paths.
- The retry is decided from fitted means, not from standard errors (the issue asks not to pick by SE).
- Where neither side's means sit nearer 0, the first fit stands, as before. The issue's "#NUM! where neither side
  resolves it" is not added: the first fit's answer is kept rather than turned into an error.

## Tests

`tests/engine/test_glmFittedSide.ts`:

- the coefficient rounded once from the counts;
- SE and Pearson χ² within a tight relative tolerance of the closed forms;
- equal to the complemented input;
- `nearerFarEdge` and `complementedSide` unit cases.

Two of these fail on main.
