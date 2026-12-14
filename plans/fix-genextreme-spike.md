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
units can round a held loc onto a value). So a climb whose scale has collapsed, below a millionth of the data's
interquartile range (of the range where half or more of the values tie: `isCollapsedScale`), must also pass a check
(`isStrictPeak`): it must be a strict local maximum of the likelihood. The gradient and Hessian are taken by central
differences in local coordinates (a share of each shape, at least a unit; loc in scales; log scale), measured from the
held loc or the value nearest loc; the Hessian must be negative definite and the Newton step to the exact peak short
(`PEAK_REACH`). The spike, where the scale shrinks onto a value, has no such point. The check runs inside the search on
every start's climb, so the best climb that passes is answered, and #NUM! only when none does.

Rounds 7 to 9 ran the check on every climb, and each round found genuine peaks it rejected: genextreme near its
support end (free and held), a shape near 0, data far from zero, t at large df. Charts, widths and Newton steps fixed
each and the next round found another, because differences at a fixed width cannot resolve every peak. The collapsed
scale is what tells the spike apart: on every sample of the review, the spikes' scales are at most about 1e-10 of the
interquartile range and the genuine peaks' at least about 1e-3, so the check runs only below 1e-6 and every other fit
is main's. Where no climb about a held loc converges, the held loc is searched as main searches it.

Rounds 4 to 6 used a different check first: moves of the scale and of loc toward nearby values that must not raise the
loglik. Each round found a move it did not try, and the last found a strict maximum it rejected (t on
`[-5e5,-5e5,-1,-1,-1,0,1,1,1,5e5,5e5]`, which scipy confirms): a strict maximum can sit next to an unbounded spike, so
no list of moves that must not beat a fit can tell them apart. The local test replaced it.

A held loc is searched on the data shifted to it (`(x − loc) / spread`, loc held at 0), so restoring units cannot
round it onto a value and a loc a few ulps off one still finds the peak scipy confirms (the test pins it). The starts
are unchanged: they depend on the spread, not the centre.

Left as it is: far from zero (around 1e14) the fitted loc is restored from standardised units at that magnitude's
rounding step, so the fit is that close to the peak and no closer. main answers those samples bit for bit the same
(pinned in the test); restoring more precisely touches every location-scale family, so it is a change of its own.

## Tests

- The sample is #NUM! (`tests/engine/test_distFit.ts`).
- The generated "maximum of the likelihood" property and the scipy reference cases still pass, over several seeds.
