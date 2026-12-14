# fix: DIST.FIT genextreme answers a fit collapsed onto the smallest value (#38)

## Problem

`DIST_FIT_SEED=1516` drew `[19.115…, 14.594…, 42.331…]`. DIST.FIT's genextreme fit ended at c −2.68, with loc on
14.594… and the scale near 0, and the generated-sample test failed its maximum check. Below c of −(n − 1), loc at the
smallest value with the scale shrinking brings the support's lower end up to that value from below. That value's
density grows as 1/scale, and the others' densities do not fall fast enough to stop it, so the likelihood rises
without bound. The fit is no maximum. scipy 1.18.1 stops in the same place, and polishing from there keeps rising.

## Fix

genextreme's `regular` (the search's admissibility filter) now also asks what t's already does on main: the scale
must span the values (`spansValues`: at least a millionth of the smallest gap between different values). A sample
whose climbs only reach the spike is `#NUM!`, as t's is.

The spike needs loc on a value, so a held loc off every value (as the search sees the standardised data) skips the
scale test: `[0, 1]` with loc held at −1e-8 keeps its strict peak at a small scale. `regular` receives the held loc
for that. A loc held on the smallest value gets the test, so the #38 sample with loc held there is `#NUM!` too.

## Scope (split in review)

Review rounds 1 to 10 grew this PR into a general strict-peak check for t and genextreme, a held-loc search
redesign and a collapsed-scale gate. Each round found more edge cases, and round 10 found two regressions in the
narrowed version. Following the round-10 checkpoint, the PR was cut back to the filter above. The rest is recorded
for separate work in #116. Its known gaps are shared with t's filter on main:

- **A close pair elsewhere.** It shrinks the smallest gap, so the spike's scale can pass the test.
- **A held loc near, but not on, a value.** It is searched as main searches it.

## Verification

- The #38 sample is `#NUM!` with loc free or held on 14.594…, and a three-value tie found by the scans is `#NUM!`. A
  genuine small-scale peak with loc held below the minimum is kept. Each of the three parts of the filter is broken
  on purpose, and each break turns a test red.
- Seeded scans of clustered samples, against main: the only difference is the tied-value spike, now `#NUM!`.
