# fix: GLM's interior check over repeated rows whose scores cancel (#649)

## Problem

The observed check that confirms an interior fit bounds each row's correction rounding by the score rounding
projected through X·H⁻¹. For #649's rows, two rows of 2^220 trials share one design row at x = 1.2·2^-110, and their
scores are ±2^221 and cancel exactly. The projection of those rows onto the rows at x = 1.5 is 0 in real arithmetic,
but its floating-point evaluation cancels to rounding the size of its terms. Times scores of 2^221, that allowance
passes the rows' room, so a resolved fit was refused (`#NUM!`). Main fits it, and #591 fits it once x is scaled.

## Fix

`interiorFit` in `glm-math.ts`: where the check over the rows as given refuses, the same check is run over the rows
with repeated design rows merged (`mergedRows`, which IRLS already fits). A merged row's score comes from its summed
counts, so the cancelling scores never form. It is the same likelihood, and `mergedRows` keeps a group apart where its
summed weight or mean would round. The step and the polishing stay on the rows as given. The merged check is only a
second chance and never refuses a fit the first accepts.

## Verification

- `test_glmRows.ts`: #649's rows fit (½, 0) with slope standard error 1/6 over the units of x, at 1, 13, 3 and 1e-6
  (red on main).
- The GLM suites are otherwise unchanged.
