# Fix: the studentized range's tail is 0 where it is a subnormal number (#47)

## Problem

`studentized-range-math.ts` integrates the range's upper tail as k · φ(z) · P(z − w < Z < z) · (…) and, for finite
degrees of freedom, that tail against the scale's density. Where the tail is below the smallest normal double, the
integrand's pieces underflow before they are summed, so a representable tail (down to the smallest subnormal)
comes out 0. `NEMENYI.TEST`, `GAMESHOWELL.TEST` and `TUKEY.HSD` then report a p-value of 0.

## Fix

A tail at or above the smallest normal double is returned exactly as before. Below it, the same integral is run
again with its integrand multiplied by 2^256 and the result multiplied by 2^-256 once, so it is rounded once into the
subnormals instead of underflowing piece by piece. The second pass is a new integration, its own subdivision
included: underflow in the first pass's values changed that pass's decisions. The outer integral (finite degrees of freedom) lifts the inner tail the same way, so neither underflows.

A tail whose upper bound is below half the smallest subnormal divided by e is 0 without the second pass
(`studentized-range-bounds.ts`): the range passes w only if a pair differs by more than w, so the tail is at most
k(k − 1)/2 · exp(−w²/4), and with ν degrees of freedom at most k(k − 1)/2 · (1 + t²/ν)^(−ν/2) for t = q/√2. Without
this, a tail far below the subnormals took the slow second pass only to answer 0.

## Verification

- `tests/engine/test_studentizedRangeSubnormal.ts` against `fixtures/studentized-range-subnormal-reference.json`
  (from `tests/tools/generate_studentized_range_subnormal_reference.py`, mpmath): k = 2 against erfc(w / 2), k = 3
  against 3 erfc(w / 2) (the pair overlaps are far below the rounding there), and k = 2 with finite degrees of
  freedom against P(|T_df| > t). Cases clear of a halfway point must be correctly rounded. Also the issue's two
  formulas. It fails on `main`.
- Differential run of the old and new code over generated groups, ranges and degrees of freedom: every tail at
  or above the smallest normal double is bit-identical; only subnormal results change.
- The quantile's search starts its bracket at q = k; where that tail is subnormal the old endpoint could be 0 (a gap of
  −∞) or an inaccurate positive subnormal, and it is now the right value, so the search can take a different path to an answer within the same convergence width.
  Measured at TUKEY.HSD's α over a grid of group counts and degrees of freedom, only a case with many of both moved,
  by one unit in the last place.
- `tests/engine/test_studentizedRangeBounds.ts`: the bounds lie above the integrated tail over generated inputs and
  never mark a reference tail as rounding to 0; ln(1 + u²) does not overflow; a tail far below the subnormals is 0.
- A finite-df tail in this range takes seconds before and after the change; the test keeps few such cases.
