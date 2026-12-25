# fix: GLM's interior check over repeated rows whose scores cancel (#649)

## Problem

The observed check that confirms an interior fit bounds each row's correction rounding by the score rounding
projected through X·H⁻¹. For #649's rows, two rows of 2^220 trials share one design row at x = 1.2·2^-110, and their
scores are ±2^221 and cancel exactly. The projection of those rows onto the rows at x = 1.5 is 0 in real arithmetic,
but its floating-point evaluation cancels to rounding the size of its terms. Times scores of 2^221, that allowance
passes the rows' room, so a resolved fit was refused (`#NUM!`). The revision before #591 fit it; since #591 it fits only once x is scaled.

## Fix

`glm-math.ts`: where `interiorFit` would answer `#NUM!` (the rows' own check never accepted, and polishing ended or
could not move), `mergedInterior` runs the same check once over the rows with repeated design rows merged
(`mergedRows`, which IRLS already fits). A merged row's score comes from its group's counts, so the cancelling scores
never form.

What the retry may accept is stated as one permitted case rather than a list of refused ones: beta must be exactly
the saturated fit over the user's own numbers (`saturatedExactly`, `glm-saturation-math.ts`, reached through
`GlmModel.saturatedAt`, which `glm.ts` sets for a binomial identity fit only). For each group of rows sharing a
design row, the supplied successes must equal the group's trials times x·beta, in exact rational arithmetic on the
supplied successes, trials and design (beta read in the scaled columns' units), and lie strictly between none and all
of the trials. A fit that matches every group's share attains the largest likelihood any fit can, and with every share
inside the range that maximum is interior. Everything else, including any rounding of a share, a column or a
residual, keeps `#NUM!`.

Every answer it changes was `#NUM!`; a fit the rows' own check accepts, at any polishing step, is untouched. The cost:
a #649-like fit that is not exactly saturated still answers `#NUM!`.

## Verification

- `test_glmRows.ts`: #649's rows fit (½, 0), slope standard error times the units 1/6, at units 1, 13, 3 and 1e-6
  (red on origin/main at units 1). Codex's edge-group, rounded-group, missed-share, rounded-share and hidden-score rows
  stay `#NUM!`, and his polished rows keep origin/main's intercept.
- `test_glmSaturation.ts`: `saturatedExactly` accepts exact fits, in scaled units both ways, and refuses a fit off
  by the smallest number, a group on either edge, a missing coefficient and non-finite input.
- Mutations that each go red: the fallback dropped; the exact equality dropped; the column exponent ignored; the
  edges admitted.
- The GLM suites are otherwise unchanged.
