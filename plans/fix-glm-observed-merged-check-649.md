# fix: GLM's interior check over repeated rows whose scores cancel (#649)

## Problem

The observed check that confirms an interior fit bounds each row's correction rounding by the score rounding
projected through X·H⁻¹. For #649's rows, two rows of 2^220 trials share one design row at x = 1.2·2^-110, and their
scores are ±2^221 and cancel exactly. The projection of those rows onto the rows at x = 1.5 is 0 in real arithmetic,
but its floating-point evaluation cancels to rounding the size of its terms. Times scores of 2^221, that allowance
passes the rows' room, so a resolved fit was refused (`#NUM!`). Main fits it, and #591 fits it once x is scaled.

## Fix

`glm-math.ts`: where `interiorFit` would answer `#NUM!` (the rows' own check never accepted, and polishing ended or
could not move), `mergedInterior` runs the same check once over the rows with repeated design rows merged
(`mergedRows`, which IRLS already fits). A merged row's score comes from its group's counts, so the cancelling scores
never form. It is taken only where:

- the observed terms carry each row's weight, so a merged row's terms are its group's (`GlmModel.weightsObserved`, set
  for the binomial family; Poisson's and negative binomial's terms do not carry the weight);
- some rows did merge, and every merged group's outcome is inside the range, so no group's maximum is on the edge
  (Codex's five-row case, whose group at x = 0 has no successes, stays `#NUM!`).

Every answer it changes was `#NUM!`; a fit the rows' own check accepts, at any polishing step, is untouched.

## Verification

- `test_glmRows.ts`: #649's rows fit (½, 0), slope standard error times the units 1/6, at units 1, 13, 3 and 1e-6
  (red on main). Codex's edge-group rows stay `#NUM!`, and his polished rows keep main's intercept.
- Mutations that each go red: the fallback dropped; the inside-the-range guard dropped.
- The GLM suites are otherwise unchanged.
