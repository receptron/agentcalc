# fix: GLM's interior check over repeated rows whose scores cancel (#649)

## Problem

The observed check that confirms an interior fit bounds each row's correction rounding by the score rounding
projected through X·H⁻¹. For #649's rows, two rows of 2^220 trials share one design row at x = 1.2·2^-110, and their
scores are ±2^221 and cancel exactly. The projection of those rows onto the rows at x = 1.5 is 0 in real arithmetic,
but its floating-point evaluation cancels to rounding the size of its terms. Times scores of 2^221, that allowance
passes the rows' room, so a resolved fit was refused (`#NUM!`). The revision before #591 fit it; since #591 it fits only once x is scaled.

## Fix

`glm-math.ts`: where `interiorFit` would answer `#NUM!` (the rows' own check never accepted, and polishing ended or
could not move), `saturatedInterior` asks `GlmModel.saturatedNear` for an exactly saturated fit near beta and answers
it. Repeated rows' large scores can cancel exactly while their rounding bound does not, so the rows' check can refuse
a resolved fit; a fit that matches every group's share attains the largest likelihood any fit can, and with every
share inside the range that maximum is interior, so no rounded check is needed once it is established exactly.

What may be accepted is one permitted case: a coefficient vector that is exactly the saturated fit over the user's
own numbers (`saturatedExactly`, `glm-saturation-math.ts`). For each group of rows sharing a supplied design row, the
supplied successes must equal the group's trials times x·beta, in exact rational arithmetic on the supplied successes,
trials and design (beta read in the scaled columns' units), and lie strictly between none and all of the trials;
every count must be within its positive trials. The certificate is about the coefficients in the scaled columns'
units: restoring a column's units may round one again on output, as for every fit.
`saturatedCandidate` tries beta and, with a constant column, beta with only its constant kept: when every group's
share is the same, the settled slope can round away from 0. `glm.ts` sets `saturatedNear` for a binomial identity
fit only.

Every answer it changes was `#NUM!`; a fit the rows' own check accepts, at any polishing step, is untouched. The cost:
a #649-like fit whose exact saturated coefficients are neither the settled ones nor the constant alone still answers
`#NUM!`.

## Verification

- `test_glmRows.ts`: #649's rows fit (½, 0), slope standard error times the units 1/6, at units 1, 13, 3, 1e-6, 25,
  50, 85 and 100 (red on origin/main at units 1), and with a balanced row more whose group's trials no double holds.
  Codex's rounded-group, rounded-share and hidden-score rows stay `#NUM!`; his missed-share rows, whose shares are
  all ½, answer (½, 0, 0) with z 0; his edge-group rows stay `#NUM!` and his polished rows keep origin/main's
  intercept.
- `test_glmSaturation.ts`: `saturatedExactly` and `saturatedCandidate` in both directions.
- Mutations that each go red: the fallback ungated; the exact equality dropped; the column exponent ignored; the
  edges admitted; the constant-only candidate dropped.
- The GLM suites are otherwise unchanged.
