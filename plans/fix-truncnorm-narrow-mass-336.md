# fix: truncnorm on a narrow or far interval (#336)

## Problem

truncnorm's CDF, SF, density and quantile came from scipy's `_log_gauss_mass`, a difference of Φs or of their logs.
On a narrow interval, whole or a narrow part of a wide one, that difference cancels. On a far interval the logs are
large and their rounding reaches the answer. #332's narrow form, switched on per sub-interval or per interval, made
the CDF fall across the switch, and moved `DIST.FIT` off its `#NUM!`.

## Approach

One mass with no cancellation anywhere, so nothing switches between an accurate form and an inaccurate one.

- `truncnorm-mass-math.ts`:
  - For 0 ≤ x ≤ y, Q(y)/Q(x) = e^(−(y² − x²)/2)·R(y)/R(x). R = Q/φ is the Mills ratio: φ/Q below 3, its
    continued fraction from 3 up, with enough terms measured against mpmath. The squares' gap is carried as a
    pair, and φ is taken with its exponent exact.
  - 1 − Q(y)/Q(x) is the share of Q(x) on [x, y]. Where the ratio is above ½ it is −expm1(−H) instead, with
    H = ∫ λ over [x, y] for the hazard λ = 1/R, by 8-point Gauss–Legendre over pieces as wide as their distance from 0. Below ½, 1 − ratio is exact enough.
  - On [lo, hi] past 0: the CDF is share(lo, y)/share(lo, hi), and the SF is Q(y)/Q(lo)·share(y, hi)/share(lo, hi).
    The log density is −(y² − lo²)/2 + ln λ(lo) − ln share(lo, hi). None of them forms ln Q(lo).
  - Across 0, each half's mass is ½·share(0, c). Below 0 is the mirror.
  - At the doubles' extremes: φ is 0 once its exponent is past the smallest double, before x² is split; equal ends have
    a zero square gap; the exponential, which may be subnormal, multiplies last. An interval narrower than φ's
    curvature can show is uniform, its tails linear and its density 1/width, so a subnormal width keeps its digits.
    The CDF and SF are kept within [0, 1].
- `truncnorm-quantile-math.ts`: from scipy's log-Φ start, Newton's method on a measure whose target does not cancel:
  - the CDF at q in the lower part, or the SF at 1 − q in the upper part;
  - on an interval across 0 with the root near 0, the signed mass from 0. Its target is (q − ½)·total plus half the
    mass between the two halves' reaches, so a nearly symmetric interval's median keeps its small offset; exactly 0
    where that target is 0.
    Steps stay in a shrinking bracket, halved in the doubles' order where Newton leaves it, so any root is reached from
    any start, an infinite end included. A Newton step that rounds to y puts the root beside y: the search moves to
    y's neighbour toward the root until the target is crossed, then answers whichever of the two Newton puts nearer.
    Newton's distance is taken on the log of a far tail (the SF above 0, the CDF below), which is near linear across
    a unit where the tail falls by orders. An interval too narrow for φ to curve answers a + q·(b − a).
- `truncnorm-fit-limit-math.ts`, used by `shaped-fits.ts`: truncnorm cut at the extremes is the exponential family
  e^(η₁x + η₂x²) with η₂ < 0, and its edge η₂ = 0 (the uniform and the tilted exponentials) is what a growing scale
  reaches. The loglik is concave, so a peak at a finite scale exists exactly where the slope in η₂ at the edge's best
  point is negative: the data's mean square below that tilted exponential's, its tilt matched to the data's mean. With
  loc held the edge is the uniform alone. A fit answers only where that holds. Without the cancelling mass, the
  likelihood on 1,2,3,3,4,5 rises smoothly to the edge, and Nelder–Mead settled on a plateau flat to rounding; a
  comparison of logliks against the uniform's could not tell a shallow real peak from that plateau, and missed the
  exponential edge.
- A sample with a finite peak can still answer `#NUM!` because the restored cut rounds past the smallest value; that
  is #431, on main too, and left out here.

## Tests

- `tests/tools/generate_truncnorm_narrow_reference.py` (mpmath at 400 bits, masses as differences of erfc on a
  half-line): #336's examples, generated narrow, sub-interval, far and across-zero cases, and quantiles at a
  support's end; extremes (roots beside huge ends, densities past exp's range, subnormal tails and widths, a nearly
  symmetric median, each with its mirror), with Q from its asymptotic series where mpmath's erfc overflows and from
  erf near 0; and, per sample, η₂ of the exponential family's fit, by matching its moments.
- `tests/engine/test_truncnormNarrow.ts`:
  - The CDF and SF are within a few units of mpmath, the density within its log's rounding, and the quantile within
    a unit or two of y or of the interval's width.
  - The CDF and SF never move against their direction by more than that rounding over consecutive doubles at each
    case and at the share's switch, nor in either endpoint. The quantile is monotone over a grid of q. The hazard is
    monotone across its switch.
- `test_distFit.ts`: main's wrong numbers on a two-unit interval are dropped; the fixture holds mpmath's.
  `test_quantileInSupport.ts`: the last q below 1 answers mpmath's root, three units below the upper end, where it
  answered the end.
  - Extremes through DIST against mpmath; roots beside a huge end exactly, from the seed, from the end and from no
    start; the unbounded support against a vast one; the CDF and SF within [0, 1] at both ends of each interval;
    order checks that fail on a NaN.
  - The finite-peak rule against mpmath's η₂ in both directions, `#NUM!` where it fails, a shallow real peak answered,
    and a held loc at a symmetric sample's centre agreeing with the free fit.
- Mutation checks: undo the integral, the continued fraction's term count, the finite-peak rule, the exact 0, the
  nearest-end choice, the exact exponent, the pair square gap, the density's reach, the equal-ends gap, the
  exponential last, the clamp, the flat interval, the halves' gap, the move beside the root, the choice between y and
  its neighbour, the settle after a move, the far tail's log, or the halving in order, and a suite fails.
