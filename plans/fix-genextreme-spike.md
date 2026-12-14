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
is held off every value (in the search's standardised coordinates): the spike needs loc on a value, so there a
peak at a small scale is genuine. The same exception applies to t, whose filter was otherwise unchanged. Found in
review: genextreme `[0, 1]` with loc −1e-8 and t `[0, 1]` with loc −1e-9, both strict maxima in scipy.

Review round 3 showed the scale filter alone cannot be made exact (a close pair elsewhere shrinks its gap; restoring
units can round a held loc onto a value). So the final say is a check on the fit in the user's units
(`holdsAsPeak`): the scale moved a little either way (`PEAK_SHARES`) must lower the loglik, and so must
shrinking it far (`SPIKE_SHARES`) with a free loc drawn at the same rate toward the nearest value and any value within
`SPIKE_REACH` scales (the path into the spike); else the fit is #NUM!. Round 4 showed that drawing loc toward the smallest or
largest value can cross into another cluster and reject a genuine peak, so far values are left out: the spike at
genextreme's end needs c past ±1, which puts that end within one scale.

A held loc is searched on the data shifted to it (`(x − loc) / spread`, loc held at 0), so restoring units cannot
round it onto a value and a loc a few ulps off one still finds the peak scipy confirms (the test pins it). The starts are unchanged: they depend on the spread, not the centre.

## Tests

- The sample is #NUM! (`tests/engine/test_distFit.ts`).
- The generated "maximum of the likelihood" property and the scipy reference cases still pass, over several seeds.
