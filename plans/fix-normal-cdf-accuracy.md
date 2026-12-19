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
- `narrow-normal-math.ts`: one scaled form of the normal on a narrow [a, b], for its mass, density, CDF, SF and quantile, rather
  than a patch per function. With m the midpoint, h the half-width and y = m + hs, φ(y) = φ(m)·e^(−cs − ds²),
  c = mh, d = h²/2, U = |c| + d, and e^(−cs − ds²) = 1 − cs − ds² + r with |r| ≤ U²e^U/2.
  - Mass: ∫ₐᵇ φ = 2hφ(m)(1 + ε), the odd cs cancelling, |ε| ≤ h²/6 + U²e^U/2. `narrowNormal(a, b)` takes the form
    where that is at most NARROW_SHARE, a quarter of a unit, for any b > a. The full width stays inside the log: a width
    of two subnormals halves to one, but its sub-intervals, a subnormal wide, halve to 0, as does an interval a
    subnormal wide, and both still take the form.
  - CDF at u = (y − a)/(b − a): u + c·u·v, v = 1 − u, the tilt a sub-interval keeps though the whole interval cancels it.
    The dropped terms are at most 2u·(h²/2 + U²e^U/2), under 2^-52 of the CDF where the form is taken; the SF is
    v − c·u·v, so the two sum to 1 to rounding.
  - Log density: −(y − m)(y + m)/2 − log(b − a), the midpoint as a pair, exact but where halving a subnormal sum
    rounds (on [0, 2^-1074] both parts are 0), the identity log φ(y) − log φ(m) =
    −(y − m)(y + m)/2 taken directly; far out, −y²/2 less a log mass near −m²/2 would subtract two logs of that size.
  - Quantile: u = q − c·q(1 − q), y = a + q·b − q·a − c·q(1 − q)(b − a). TwoProduct gives q·b and q·a each as an
    exact pair only while the product's rounding error stays above the subnormals, so a and b below 1 are first scaled
    together by 2^k, exactly, putting the larger near [1, 2), just below 1 where log2 rounds up (#332's fourth review: on [−1.31e-309, 1.31e-309] the
    unscaled products underflowed and the answer took the wrong sign). The five parts and the tilt, at the same scale,
    are summed by two TwoSum cascades and a final sum, which leave under 2^-140 of |a| + |b|, and y is unscaled by one
    multiplication, rounding once; a product that underflows even scaled, q near 2^-1074, loses up to half a subnormal
    of the scaled sum; so endpoints of opposite sign cancel exactly whichever end is near, where a rounded
    width times q does not, as #332's third review found near q = 1. The contract, by inverting the CDF: within a unit of the exact quantile x*
    plus (b − a)·E(q) and that summation's share, E(q) = (c²/4 + d/6)·|1 − 2q| + 2U²e^U + 2^-52·|c|·q(1 − q); the c² and
    d terms are what u + c·u·v and its inverse leave, the last the tilt term's rounding.
  - No narrow output subtracts two large quantities: u and v are each a quotient of a difference of nearby or
    opposite-signed doubles, the tilt and its corrections are small, and the mass is a value, not a difference. Nor does
    any other lose to underflow: differences of subnormals are exact, the quotients round once, and the products that
    underflow in the log density and the tilt are themselves far below a unit of what they are added to.
  - `truncnorm-family.ts`: `logMass` takes `narrowLogMass` first; cdf and sf take `narrowCdf` / `narrowSf` where the
    whole interval is narrow, and `logTails` otherwise, main's, whose sub-intervals take Φ's tails whatever their width;
    `truncatedQuantile` takes `narrowQuantile`; `densityFor` takes `narrowLogDensity`, so the fits do too, hoisted.
- `logDensityFor(shapes)`, optional on a `StandardFamily`, returns the log density with the shapes' invariants taken
  once. truncnorm's takes `logMass(a, b)` once rather than per row; `logDensities` in `distribution-fit-families.ts`
  hoists it, the support and log(scale) over a column, and `logLikelihood` and `shaped-fits.ts` sum it. Bit-identical:
  DIST.FIT over every fit family and generated samples answers the same doubles as before.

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
  from 2 to 3, about 10 times near ±SERIES_REACH. truncnorm's 10,000-row log-likelihood, several times main's with the
  per-row mass, is a fraction of it with the mass hoisted.
- Left out: the lower tail beyond −SERIES_REACH, where the gamma tail is still off by tens of units and more far out, growing
  with |z| (likely the rounding of z²/2 inside the exponential, not checked); and part of the cost. The terms rise
  to about e^|w| before they fall, so the count the bound needs grows with |z|, and near the reach a call still costs
  several times the gamma tail's; a cheaper Φ there needs another method than this series. And truncnorm's moderately
  narrow intervals, too wide for the midpoint form, whose mass Φ(b) − Φ(a) still cancels digits (main's did too); a
  Hermite expansion of the mass about the midpoint, 2φ(m)·Σ He₂ₖ(m)h^(2k+1)/(2k+1)!, would cover them. And in a far tail the
  wide path's CDF, logMass(a, y) − logMass(a, b) from Φ's log tails, subtracts two logs near −a²/2 and loses digits
  growing with a² (at a = 1000 about 2.7e-8 of it), as main's does; the narrow form avoids it only where the whole
  interval is narrow. Nor does the wide path take the midpoint mass for a narrow sub-interval [a, y] or [y, b]:
  switching one numerator to it where the other regime's Φ difference is off by its cancellation made the CDF fall as y
  rose (#332's fifth review, `=DIST("truncnorm",2.68095682795178E-8,{1E-9,5E-8},"cdf")` above the same at ...79E-8 by
  7.5e-10), and a rule consistent across the switch needs a sub-interval mass accurate in both regimes, a new
  approximation; so such a CDF keeps main's answer, 0.5267258826982095 at both, where mpmath gives 0.5267258832554654,
  and is left to a separate issue. Beyond the
  reach the upper tail is the nearest double at the points sampled, not everywhere: at z = 4.524052 it is a unit off.

## Tests

- `tests/engine/test_normalCdfNearest.ts`: at every z of a generated grid over [−SERIES_REACH, SERIES_REACH] (both tails, small |z|
  either side, a subnormal z, the reach's edges) `normalCdf` is the rounded Φ outside the band of halfway, and one of
  the two doubles bracketing Φ inside it; the same at z hunted near halfway (#332's review cases among them), some inside the band;
  `seriesTermCount` against the first qualifying N worked in mpmath on both signs, N ± 1 allowed only where the bound's
  ratio is within rounding of 1; the upper tail beyond the reach is the rounded Φ at the sampled points; main's answers
  in the lower tail beyond the reach, the subnormal ones included, are pinned as snapshots; `NORM.S.DIST`, `NORM.DIST`
  and `NORMSDIST` at #321's arguments; ±0, ±Infinity and NaN; the quantile between Φ(−SERIES_REACH) and SERIES_FROM,
  and the rounded complements of those p evaluated at each double, on the nearest double away from halfway and a
  neighbour of it near halfway, the neighbour being the other double bracketing the exact value, from the signed
  residual, so the wrong-side one fails; truncnorm on narrow intervals (a few to a million units wide, across 0 with
  endpoints far apart in units, symmetric or asymmetric with q near either end, subnormal and near-subnormal across 0,
  off 0 up to the criterion, far tails
  out to |a| near 2^12.5, one and two subnormals wide, q near ½), drawn clear of the
  criterion: the log pdf within the log-density's rounding of mpmath, cdf and sf within 2^-50 relative and summing to 1,
  the ppf within its contract; #332's `DIST` formulas, the far-tail pdf among them; and the midpoint form taken only where its true error is
  within a quarter unit, with the bound above that error; on wide intervals within ±4, some with an end near 0, and
  #332's fifth-review two, at a y where [a, y] or [y, b] crosses the criterion (bisected over the doubles) and its
  mirror, the CDF does not fall nor the SF rise over the 128 doubles about y, nor between `DIST`'s answers at that
  review's two arguments. References at 80 digits from Φ, or from φ's integral over
  [0, 1] scaled by φ(a) and the width where Φ(b) − Φ(a) would keep too few digits. From
  `tests/tools/generate_normal_cdf_nearest_reference.py`.
- The round-2 check that the truncated sum rounds as `normalCdfExcess(z, 0)` does is removed: it rejects a correct
  answer inside the band, where the two sums may round to different neighbours, and outside it is implied by the
  nearest assertion; the term-count test now guards the cut. Rewiring `normalCdf` to the full series cannot be told
  from doubles alone, as both are correct.
- `tests/engine/fixtureFields.ts`: the fixture readers this suite and `test_normalQuantileNearest.ts` shared by copy.
- `tests/engine/test_normalQuantileNearest.ts`: the snapshots of main's quantile within Φ(±SERIES_REACH) move into the new
  fixture as mpmath references; the snapshots beyond stay.
- `tests/engine/test_inverseSubnormalTarget.ts`: `POWER.TTEST`'s power at its lowest level is 1 − a noncentral CDF that
  rounds to 1, and main's answer was pinned bit for bit. It moves by a unit of 1 either way with Φ. The true power, by
  quadrature in mpmath, is far below that unit, so the test holds the answer within a unit of 1 of it rather than to
  either noise value.
