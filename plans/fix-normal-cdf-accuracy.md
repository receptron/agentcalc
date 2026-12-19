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
- `normalCdf(z)` is `normalCdfSeries(z)` for |z| ≤ SERIES_REACH, rounded once, so it lands on the nearest double but
  within the series' own error of halfway. Beyond the reach, ±Infinity and NaN keep `normalUpperTail(−z)`.
  `normalUpperTail`, `normalCdfExcess` and the quantile's band are unchanged.

## Scope

- Every caller of `normalCdf` gets the nearest Φ within the reach. A caller's answer can still sit units from mpmath
  where its own z is rounded (`NORM.DIST`'s (x − mean)/sd, `PROPORTIONS.ZTEST`'s pooled z): the rounding of z is
  amplified by φ(z)·z/Φ(z), so those answers can move away from mpmath while being the nearest Φ of the z computed.
- The normal quantile steps on `normalCdf` below SERIES_FROM. Between Φ(−SERIES_REACH) and SERIES_FROM, and the mirror,
  its steps now see the series' Φ, so `NORM.S.INV` and every quantile caller move there, to the nearest double except
  within a few hundredths of a unit of halfway. That is right: the quantile is the root of the Φ it steps on. Moving
  SERIES_FROM itself down to Φ(−SERIES_REACH) is left to the quantile.
- Left out: the lower tail beyond −SERIES_REACH, where the gamma tail is still off by tens of units and more far out, growing
  with |z| (likely the rounding of z²/2 inside the exponential, not checked); and part of the cost. The terms rise
  to about e^|w| before they fall, so the count the bound needs grows with |z|, and near the reach a call still costs
  several times the gamma tail's; a cheaper Φ there needs another method than this series.

## Tests

- `tests/engine/test_normalCdfNearest.ts`: at every z of a generated grid over [−SERIES_REACH, SERIES_REACH] (both tails, small |z|
  either side, a subnormal z, the reach's edges) `normalCdf` is the rounded Φ; the upper tail beyond the reach is the
  rounded Φ; main's answers in the lower tail beyond the reach, the subnormal ones included, are pinned as snapshots;
  the truncated sum rounding as `normalCdfExcess(z, 0)` does at every grid z; `NORM.S.DIST`, `NORM.DIST` and
  `NORMSDIST` at #321's arguments; ±0, ±Infinity and NaN; the quantile between
  Φ(−SERIES_REACH) and SERIES_FROM, and the mirror, on the nearest double away from halfway and a neighbour of it near halfway. From
  `tests/tools/generate_normal_cdf_nearest_reference.py`.
- `tests/engine/test_normalQuantileNearest.ts`: the snapshots of main's quantile within Φ(±SERIES_REACH) move into the new
  fixture as mpmath references; the snapshots beyond stay.
- `tests/engine/test_inverseSubnormalTarget.ts`: `POWER.TTEST`'s power at its lowest level is 1 − a noncentral CDF that
  rounds to 1, and main's answer was pinned bit for bit. It moves by a unit of 1 either way with Φ. The true power, by
  quadrature in mpmath, is far below that unit, so the test holds the answer within a unit of 1 of it rather than to
  either noise value.
