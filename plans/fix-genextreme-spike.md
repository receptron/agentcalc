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
peak at a small scale is genuine. The same exception applies to t. Found in
review: genextreme `[0, 1]` with loc −1e-8 and t `[0, 1]` with loc −1e-9, both strict maxima in scipy.

Review round 3 showed the scale filter alone cannot be made exact (a close pair elsewhere shrinks its gap; restoring
units can round a held loc onto a value). So the final say is a check on the fit (`holdsAsPeak`), measured from the
held loc or the value nearest loc so its small moves are exact even far from zero: the scale moved a little either way
(`PEAK_SHARES`) must not raise the loglik beyond rounding, and nor may shrinking it far (`SPIKE_SHARES`) with a free loc
drawn at the same rate toward one of the nearest distinct values within `SPIKE_REACH` scales (at most
`SPIKE_ANCHORS` of them, so the check is a fixed number of passes over the data); else the fit is #NUM!. Drawing loc
toward a far value can cross into another cluster and reject a genuine peak, so far values are left out: the spike at
genextreme's end needs c past ±1, which puts that end within one scale.

A held loc is searched on the data shifted to it (`(x − loc) / spread`, loc held at 0), so restoring units cannot
round it onto a value and a loc a few ulps off one still finds the peak scipy confirms (the test pins it). The starts
are unchanged: they depend on the spread, not the centre.

Left as it is: the search keeps only its best start, so if that fails the check the fit is #NUM! even should a lower
start pass. No sample showing it has been found.

## Tests

- The sample is #NUM! (`tests/engine/test_distFit.ts`).
- The generated "maximum of the likelihood" property and the scipy reference cases still pass, over several seeds.
