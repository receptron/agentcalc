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
    The CDF and SF are kept within [0, 1]. A part of an interval narrower than that is its width over the total, times
    λ, so a subnormal part is divided before it is scaled. Above 3 the hazard is the continued fraction itself, never
    the reciprocal of a Mills ratio that may be subnormal.
- `truncnorm-quantile-math.ts`: a search in the doubles' order on a measure whose target does not cancel:
  - the CDF at q in the lower part, or the SF at 1 − q in the upper part;
  - on an interval across 0 with the root near 0, the signed mass from 0. Its target keeps q's digits: q·total − below
    for small q, above − (1 − q)·total for q near 1, and between them (q − ½)·total plus half the mass between the
    two halves' reaches, so a nearly symmetric interval's median keeps its small offset; exactly 0 where that is 0.
    The search halves [a, b] in the doubles' order, an infinite end included, so its path depends on the target
    alone: equal targets give the same answer and a larger target never a smaller one, even where rounding leaves the
    measure not monotone across a double. Each end's target form is bounded by the about-½ form at its quarter. It ends with the root between two adjacent doubles and answers the one on the root's side
    of their middle, the measure there taken from the mass math's tails at that middle: across one double the hazard
    is constant to rounding, so H to the middle is H to the lower double plus half the hazard times their gap. No
    estimate of distance is used, so the nearer double is found where the tail falls by orders across one double,
    and adjacent q keep their order. An interval too narrow for φ to curve interpolates on ends scaled to normal numbers, from its nearer end or, about ½,
    from the ends' sum with its rounding carried.
- `truncnorm-fit-limit-math.ts`, used by `shaped-fits.ts`: truncnorm cut at the extremes is the exponential family
  e^(η₁x + η₂x²) with η₂ < 0, and its edge η₂ = 0 (the uniform and the tilted exponentials) is what a growing scale
  reaches. The loglik is concave, so a peak at a finite scale exists exactly where the slope in η₂ at the edge's best
  point is negative: the data's mean square below that tilted exponential's, its tilt matched to the data's mean. With
  loc held the edge is the uniform alone, compared with c² cancelled out so a far loc keeps the digits. A fit answers only where that holds. Without the cancelling mass, the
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
  - Extremes through DIST against mpmath; roots beside a huge end or on an interval a few units wide exactly; the
    same quantile from the seed, from either end and from no start; the unbounded support against a vast one; the CDF and SF within [0, 1] at both ends of each interval;
    order checks that fail on a NaN.
  - Adjacent q around the target's quarter switches, and on a flat interval, answer quantiles in order; the CDF, SF and
    mass from 0 at a step's middle lie between their values at its ends on every route; the CDF and SF rows come from
    the mass module itself as through DIST.
  - The finite-peak rule against mpmath's η₂ in both directions, `#NUM!` where it fails, a shallow real peak answered,
    a held loc, near or far, against mpmath's sign of the mean square about it less the uniform's, and a held loc at
    a symmetric sample's centre agreeing with the free fit.
- Mutation checks: undo the integral, the continued fraction's term count, the finite-peak rule, the exact 0, the
  exact exponent, the pair square gap, the density's reach, the equal-ends gap, the exponential last, the clamp, the
  flat interval, the halves' gap, the choice by the middle (or by interpolating the ends), the halving when the
  bracket stalls, the target from the nearer end, the flat interval's nearer end, the share over the total, the
  hazard as the fraction, the held loc without cubes, the middle bounded by its ends, the quarter forms bounded at their switch, the flat
  median from the middle, the mass unit, or the held loc's offsets summed exactly, and a suite fails. A subnormal q's
  quantile, solved against a subnormal measure, is #439. Undoing the search in order, the end's density in a narrow part, or the scaling of
  huge data also fails a suite. A far held loc's climb ending far below the uniform limit is #441. The finite-peak rule is judged on the
  data and held loc as given, before standardising, with huge data scaled by a power of two; undoing either fails a suite.
