# DIST.FIT genextreme: no fit on the spike at the smallest value (#38)

`DIST_FIT_SEED=1516` drew `[19.115…, 14.594…, 42.331…]`, and genextreme's fit ended at c −2.68, loc on the
smallest value and a scale near 0, which is not a maximum: nudging loc raises the loglik.

## Cause

Below c of −(n − 1), loc at the smallest value with the scale shrinking (the support's lower end approaching it from below) raises the
likelihood without bound: that value's density grows as 1/scale while each other one falls only as scale^(−1/c).
It is t's spike. genextreme was filtered only by its upper shape bound (c ≤ 1).

## Against scipy 1.18.1

`genextreme.fit` on the sample stops at c −6.94, loc 15.02, scale 2.94, with the support's lower end just below the
smallest value as well; Nelder-Mead polishing from there keeps rising toward the spike. There is no peak at a
scale that spans the values, so the answer is #NUM!, as the docs list for a fit with no maximum.

## Fix

genextreme's `regular` also asks that the scale span the values, the same test t uses (`spansValues`), unless loc
is held below the smallest value: there the lower end cannot reach it and no spike can form, so a peak at a small
scale is genuine (`[0, 1]` with loc −1e-8, found in review).

## Tests

- The sample is #NUM! (`tests/engine/test_distFit.ts`).
- The generated "maximum of the likelihood" property and the scipy reference cases still pass, over several seeds.
