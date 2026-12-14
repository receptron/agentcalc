# fix: DIST.FIT genextreme answers a fit collapsed onto the smallest value (#38)

## Problem

`DIST_FIT_SEED=1516` drew `[19.115…, 14.594…, 42.331…]`. DIST.FIT's genextreme fit ended at c −2.68, with loc on
14.594… and the scale near 0, and the generated-sample test failed its maximum check. Below c of −(n − 1), loc at the
smallest value with the scale shrinking brings the support's lower end up to that value from below. That value's
density grows as 1/scale, and the others' densities do not fall fast enough to stop it, so the likelihood rises
without bound. The fit is no maximum. scipy 1.18.1 stops in the same place, and polishing from there keeps rising.

## Fix

genextreme's `regular` (the search's admissibility filter) rejects a shape below `spikeShape`: −(n − k)/k, for
k copies of the smallest value. Translate that value to 0 and shrink loc and scale together by t. Each copy adds −1
to d loglik / d log t, and each other value adds less than −1/c while the value is inside the support. So for c below
the bound the slope is negative everywhere: shrinking always raises the likelihood, and no peak exists there, only
the spike. This rule replaces a scale test (t's `spansValues` on main). Review round 11 found a three-point sample
whose spike stopped just above that test's cutoff ([0, 0.000508…, 1]); the shape bound has no cutoff to stop above.

The argument needs loc to move with the scale, so the bound applies with loc free or held on the smallest value
(`isPeakShape`). Both are judged as the search sees the standardised data. A held loc a few ulps from the minimum
can round onto it (`[0, 1]` with loc −1e-18), and then it is bounded too; main's fit there had already lost the
requested loc. Distinct values can likewise merge into one tie (`[0, 1e-18, 1]`), which raises k and so the bound.
On the samples tried, those give `#NUM!` on main as well. With loc held anywhere else, fits are main's: `[0, 1]`
with loc held at −1e-8 keeps its strict peak at c −9.32.

## Scope (split in review)

Review rounds 1 to 10 grew this PR into a general strict-peak check for t and genextreme, a held-loc search
redesign and a collapsed-scale gate. Each round found more edge cases, and round 10 found two regressions in the
narrowed version. Following the round-10 checkpoint, the PR was cut back to the filter above. The rest is recorded
for separate work in #116: t's own spike filter, and held-loc fits that are not maxima.

## Verification

- **Tests.** The #38 sample is `#NUM!` with loc free or held on 14.594…, and so are round 11's three-point sample
  and a three-value tie found by the scans. A genuine small-scale peak with loc held below the minimum is kept.
  Unit tests pin `spikeShape` and `isPeakShape`. A seeded property test checks the argument above: below the bound,
  halving loc and scale never lowers the loglik beyond rounding (halving keeps their ratio exact, round 12; the
  terms' own rounding can still cost an ulp, round 14). Moved above the bound, the same test fails.
- **Mutations.** Each was applied and the suite run: removing the bound; applying it only to free loc; applying it to
  every held loc; ignoring ties; loosening it; tightening it. Each turns a test red.
- **Against main.** In seeded scans of clustered samples, the only difference from main is the tied-value spike, now
  `#NUM!`.
