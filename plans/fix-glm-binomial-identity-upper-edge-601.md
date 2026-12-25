# fix: a binomial identity GLM near all its trials is fitted on its failures (#601)

## Problem

A binomial identity fit whose mean lies within ulps of 1 keeps only a few digits of 1 − μ, and with them of the
variance μ(1 − μ) Fisher's covariance weighs its row by. The same fit of the failures puts that row's mean near 0,
where it is exact, so the two orientations' standard errors differed (#601). With identical rows one success short of
all their trials at a constant column, the fit's verdict turned on the rounding of
1 − μ and changed with the units.

## Fix

Following Codex's design consult on #601:

- `src/engine/functions/glm-complement-math.ts`, pure: `failureSide` finds the design's constant column
  (`constantEntry`, so a constant x without `const` counts) and, where the smallest failure share above 0 (from the
  counts) is below the smallest success share above 0, every row's trials are at most 2^53 and its trials less its successes is
  exact (`twoSum`), gives the failure shares; ties, a complement that would round, or trials past the doubles'
  integers (where one ulp of a share near ½, coarser among the failures, can be many standard errors) keep the
  successes. `successCoefficients`
  maps the failures' coefficients back: the constant column's 1/entry less its coefficient, every other negated.
- `glm.ts` fits the chosen side for binomial + identity, takes the summary rows from that fit (log-likelihood,
  deviance and Pearson χ² are the same either way), and maps only the coefficients; the covariance is unchanged by
  the reflection, and z, p and the intervals are recomputed from the mapped coefficients.

## Verification

- `tests/tools/generate_glm_upper_edge_reference.py` solves #601's rows at high precision and writes the coefficients and
  standard errors of both orientations; `test_glmUnits.ts` compares both orientations against it at every edge scale.
  The constant-column case is checked against its closed form, share (T − 1)/T and standard error √((1 − 1/T)/3)/T
  times the units, at several scales. Both are red on main.
- `test_glmComplement.ts` covers `failureSide` (chosen, kept on ties and nearer-none, no constant column, a constant
  column anywhere, missing trials, no rows) and `successCoefficients`.
- Why above 0: a share p keeps 1 − p to a relative ε·p/(1 − p), worst at the largest p short of 1, and a failure
  share likewise; the side whose worst is smaller is fitted, and shares of exactly 0 or 1 round nothing.
- Mutations that each go red: ties fitted on the failures; the constant's entry ignored; failure shares taken as
  1 − share; the exactness check dropped; the trials cap dropped; shares of 0 counted (Codex's rows with trials far past 2^53, whose
  Pearson χ² and contrast it erased).

## Not in scope

- The switch needs a constant column and an observed failure share strictly below every success share; a fitted
  mean near 1 alone does not trigger it.

- Rows near both edges, and a fitted mean near 1 with no observed share there: the side chosen from the observed shares
  does not certify the fitted tail (#677).
- The binomial log link's failure share near 1 (#675).
