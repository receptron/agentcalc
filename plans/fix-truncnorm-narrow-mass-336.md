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
    H = ∫ λ over [x, y] for the hazard λ = 1/R, by 8-point Gauss–Legendre over pieces as wide as their distance from
    0. Below ½, 1 − ratio is exact enough.
  - On [lo, hi] past 0: the CDF is share(lo, y)/share(lo, hi), and the SF is Q(y)/Q(lo)·share(y, hi)/share(lo, hi).
    The log density is −(y² − lo²)/2 + ln λ(lo) − ln share(lo, hi). None of them forms ln Q(lo).
  - Across 0, each half's mass is ½·share(0, c). Below 0 is the mirror.
- `truncnorm-quantile-math.ts`: from scipy's log-Φ start, Newton's method on a measure whose target does not cancel:
  - the CDF at q in the lower part, or the SF at 1 − q in the upper part;
  - on an interval across 0 with the root near 0, the signed mass from 0, and exactly 0 where that target is 0.
  Steps stay in a shrinking bracket. The answer is whichever of its ends and its last point lands nearest the
  target.
- `shaped-fits.ts`: as the scale grows, truncnorm cut at the extremes tends to the uniform on them. A fit answers
  only if its loglik beats −n·ln(range), as t's must beat the normal's. Without the cancelling mass, the likelihood
  on 1,2,3,3,4,5 rises smoothly to that limit, and Nelder–Mead settled on a plateau flat to rounding.

## Tests

- `tests/tools/generate_truncnorm_narrow_reference.py` (mpmath at 400 bits, masses as differences of erfc on a
  half-line): #336's examples, generated narrow, sub-interval, far and across-zero cases, and quantiles at a
  support's end.
- `tests/engine/test_truncnormNarrow.ts`:
  - The CDF and SF are within a few units of mpmath, the density within its log's rounding, and the quantile within
    a unit or two of y or of the interval's width.
  - The CDF and SF never move against their direction by more than that rounding over consecutive doubles at each
    case and at the share's switch, nor in either endpoint. The quantile is monotone over a grid of q. The hazard is
    monotone across its switch.
- `test_distFit.ts`: main's wrong numbers on a two-unit interval are dropped; the fixture holds mpmath's.
  `test_quantileInSupport.ts`: the last q below 1 answers mpmath's root, three units below the upper end, where it
  answered the end.
- Mutation checks: undo the integral, the continued fraction's term count, the uniform limit, the exact 0, the
  nearest-end choice, the exact exponent or the pair square gap, and a suite fails.
