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
review: genextreme `[0, 1]` with loc −1e-8 and t `[0, 1]` with loc −1e-9, both strict maxima in scipy. A held loc
that standardises onto a value (−1e-18 on `[0, 1]`) is on it as far as the search can tell, and stays #NUM!.

Review round 3 showed the scale filter alone cannot be made exact (a close pair elsewhere shrinks its gap; restoring
units can round a held loc onto a value). So the final say is a check on the fit in the user's units
(`holdsAsPeak`): shrinking the scale to 0.9 and 0.1 of it, with a free loc drawn toward the smallest, largest and
nearest value at the same rate (the path into the spike), must not raise the loglik, or the fit is #NUM!. A held
loc is answered exactly as given.

## Tests

- The sample is #NUM! (`tests/engine/test_distFit.ts`).
- The generated "maximum of the likelihood" property and the scipy reference cases still pass, over several seeds.
