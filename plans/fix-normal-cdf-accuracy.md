# Fix: normalCdf lands tens of units off at ordinary z (#321)

## Problem

`normalCdf(z)` is `normalUpperTail(−z)`, ½·Q(½, z²/2) through the incomplete gamma. Over the ordinary range of z it
lands up to dozens of units in the last place from Φ(z), the worst in the lower half, where Φ is small. Measured
against mpmath `ncdf` over a generated z grid. It is behind
`NORM.S.DIST`, `NORM.DIST` and `NORMSDIST`, and every internal caller: p values, power, option values, probit links,
fits, and the normal quantile's own Halley steps below SERIES_FROM.

The engine reads a formula's literal to its first 15 significant digits, as Excel does, so
`=NORM.S.DIST(-1.6448536269514726,TRUE)` asks for Φ(−1.64485362695147): 0.04999999999999988 against the rounded
0.05000000000000028. The issue's mpmath column is Φ at the full double.

## Change

- `normal-cdf-excess-math.ts` exports `SERIES_REACH`, the largest |z| its series is summed for.
- `normal-cdf-series-math.ts`: `normalCdfSeries(z)`, the same series by Horner's rule over precomputed double-double
  coefficients cₙ = 1/(n!(2n + 1)), cut per z. From n ≥ |w| (w = −z²/2) the terms alternate and shrink, so the tail
  from term N is below cN·|w|^N; the sum stops at the first such N where |z|/√(2π)·cN·|w|^N ≤ 2^-107·F, F a lower bound
  of Φ(z) (½ for z ≥ 0; below, the larger of ½ − |z|φ(0) and Gordon's φ(x)·x/(1 + x²)). A unit of Φ's double is at
  least 2^-53·Φ, so the dropped tail is below 2^-54 of it, under the arithmetic's own error. Each Horner step does
  ddMultiply then ddAdd's operations in the same order, kept in locals, because allocating their pairs cost more than
  the arithmetic.
  `seriesTermCount(z)` is that N, pure and exported so the cut is tested on its own.
- `normalCdf(z)` is `normalCdfSeries(z)` for |z| ≤ SERIES_REACH, rounded once. The promise: the nearest double, except
  where Φ(z) lies within 2^-52·K(z) of a unit of halfway between two, where it is one of the two. K(z) =
  (½ + |z|/√(2π)·Σ cₙ|w|ⁿ)/Φ(z) is the sum's condition: ½ + z/√(2π)·Σ cancels for z < 0, and the double-double
  error, a few 2^-106 of the largest partial sums, is amplified by ½/Φ in units of Φ. The band is an observed envelope,
  not a proof: the double-double error measured against mpmath over thousands of z per half-unit bin of z stays within
  it, closest at about 2^-0.6 of it. It is 2^-52 of a unit at z = 0, about 2^-40.8 at SERIES_REACH and about 2^-22.6
  at −SERIES_REACH, the generated endpoint values. Run
  `tests/tools/generate_normal_cdf_nearest_reference.py` for each z's "band". No higher-precision fallback is taken
  inside the band: it costs a second evaluation for a gain of one unit on a set of z that rarely occurs.
  Beyond the reach, ±Infinity and NaN keep `normalUpperTail(−z)`. `normalUpperTail`, `normalCdfExcess` and the
  quantile's band are unchanged.
- truncnorm stays on main's Φ until #336, bit for bit: its mass from Φ differences broke ties and order that main's
  kept (#332's seventh review). `gammaNormalCdf(z)`, main's `normalUpperTail(−z)` for every z, is exported from
  `distribution-math.ts`; the normal quantile and the log tails take their Φ as a parameter (`normalQuantileOn`,
  `logNormalCdfOn`, `normalQuantileOfLogOn`), the exported `normalQuantile`, `logNormalCdf` and
  `normalQuantileOfLog` binding the series' Φ as before, and `truncnorm-family.ts` binds `gammaNormalCdf` for its
  direct Φ, its log tails and its inverse.

## Scope

- Every caller of `normalCdf` gets the nearest Φ within the reach, under the band above. A composite can still sit
  units from mpmath where its own z is rounded (`NORM.DIST`'s (x − mean)/sd, `PROPORTIONS.ZTEST`'s pooled z): the
  rounding of z is amplified by φ(z)·z/Φ(z), so those answers can move away from mpmath while being the nearest Φ of the
  z computed. One that subtracts rounded legs loses digits to the subtraction whatever each leg is:
  `=BLACKSCHOLES("call",1,1,1,0,0.234375)` moves from 0.09328852777874547, the nearest double, to 0.09328852777874541,
  4 units off.
- The normal quantile steps on `normalCdf` below SERIES_FROM. Between Φ(−SERIES_REACH) and SERIES_FROM, and the mirror,
  its steps now see the series' Φ, so `NORM.S.INV` and every quantile caller move there, to the nearest double except
  within a few hundredths of a unit of halfway. That is right: the quantile is the root of the Φ it steps on. Moving
  SERIES_FROM itself down to Φ(−SERIES_REACH) is left to the quantile.
- Cost, on a loaded machine, warm Node, against main: about 5 to 6 times per call at |z| near 1, about 3 times at |z|
  from 2 to 3, about 10 times near ±SERIES_REACH. truncnorm, on main's Φ, costs what it did.
- Left out: the lower tail beyond −SERIES_REACH, where the gamma tail is still off by tens of units and more far out, growing
  with |z| (likely the rounding of z²/2 inside the exponential, not checked); and part of the cost. The terms rise
  to about e^|w| before they fall, so the count the bound needs grows with |z|, and near the reach a call still costs
  several times the gamma tail's; a cheaper Φ there needs another method than this series. Beyond the
  reach the upper tail is the nearest double at the points sampled, not everywhere: at z = 4.524052 it is a unit off.
- Left out → #336: truncnorm's own accuracy, which stays main's code on main's Φ. On the series' Φ it reversed CDF,
  SF and PPF on ordinary supports, answered #NUM! where the ends' distinct Φ log alike, and gave `DIST.FIT` on
  1, 2, 2, 3, 3, 4 a maximum that does not exist (#332's seventh review). A scaled midpoint form for intervals
  so narrow that Φ(a) and Φ(b) round alike was tried here and taken out: wherever it switches with the Φ-difference
  form, for a sub-interval as y moves or for the whole interval as b moves, the answer jumps by the other form's
  cancellation error, so the CDF, SF, quantile and density reverse across the switch (#332's fifth and sixth
  reviews), and on 1, 2, 3, 3, 4, 5 it gave `DIST.FIT` a maximum above the likelihood's supremum where main answers
  #NUM!. A rule consistent across the switch needs a mass accurate in both regimes, a new approximation (a Hermite
  expansion about the midpoint, or a double-double Φ difference). The far-tail cancellation of the wide path,
  logMass(a, y) − logMass(a, b) from Φ's log tails, belongs there too.

## Tests

- `tests/engine/test_normalCdfNearest.ts`: at every z of a generated grid over [−SERIES_REACH, SERIES_REACH] (both tails, small |z|
  either side, a subnormal z, the reach's edges) `normalCdf` is the rounded Φ outside the band of halfway, and one of
  the two doubles bracketing Φ inside it; the same at z hunted near halfway (#332's review cases among them), some inside the band;
  `seriesTermCount` against the first qualifying N worked in mpmath on both signs, N ± 1 allowed only where the bound's
  ratio at N − 1 or N is within rounding of 1, or |w| is within rounding of N or N − 1, which happens only at
  z = ±1e-300, where z²/2 underflows to 0 in doubles and the engine stops at 0 terms where mpmath takes 1; the upper tail beyond the reach is the rounded Φ at the sampled points; main's answers
  in the lower tail beyond the reach, the subnormal ones included, are pinned as snapshots; `NORM.S.DIST`, `NORM.DIST`
  and `NORMSDIST` at #321's arguments; ±0, ±Infinity and NaN; the quantile between Φ(−SERIES_REACH) and SERIES_FROM,
  and the rounded complements of those p evaluated at each double, on the nearest double away from halfway and a
  neighbour of it near halfway, the neighbour being the other double bracketing the exact value, from the signed
  residual, so the wrong-side one fails. From `tests/tools/generate_normal_cdf_nearest_reference.py`.
- The round-2 check that the truncated sum rounds as `normalCdfExcess(z, 0)` does is removed: it rejects a correct
  answer inside the band, where the two sums may round to different neighbours, and outside it is implied by the
  nearest assertion; the term-count test now guards the cut. Rewiring `normalCdf` to the full series cannot be told
  from doubles alone, as both are correct.
- `tests/engine/test_distFit.ts`: truncnorm on main's Φ: `DIST.FIT` on 1, 2, 3, 3, 4, 5 and on 1, 2, 2, 3, 3, 4 answers
  #NUM!, main's answer, where the narrow form and then the series' Φ reported a maximum that does not exist; `DIST` on
  cells −0.14919999999999997 in [−0.1492, −0.14919999999999994] answers main's pdf, cdf and sf; and the review's CDF,
  SF and PPF pairs keep main's order.
- `tests/engine/fixtureFields.ts`: the fixture readers this suite and `test_normalQuantileNearest.ts` shared by copy.
- `tests/engine/test_normalQuantileNearest.ts`: the snapshots of main's quantile within Φ(±SERIES_REACH) move into the new
  fixture as mpmath references; the snapshots beyond stay.
- `tests/engine/test_inverseSubnormalTarget.ts`: `POWER.TTEST`'s power at its lowest level is 1 − a noncentral CDF that
  rounds to 1, and main's answer was pinned bit for bit. It moves by a unit of 1 either way with Φ. The true power, by
  quadrature in mpmath, is far below that unit, so the test holds the answer within a unit of 1 of it rather than to
  either noise value.
