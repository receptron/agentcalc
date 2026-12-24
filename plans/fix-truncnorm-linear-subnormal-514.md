# fix: truncnorm quantile at a subnormal q with a lower end above -1 (#514)

## Problem

`DIST("truncnorm", q, {a, b}, "ppf")` with a > -1 and q below the smallest normal double searched the CDF equation.
The CDF near such a root is itself subnormal, too coarse to tell the doubles near the root apart, so the search
stopped a few steps of the smallest double from mpmath's root.

## Change

truncnorm-quantile-math.ts `linearTailQuantile`. For q below the smallest normal double and a > LOG_TAIL_END:

- The root is a step of a few times the smallest normal double at most from a, across which the density is flat. The answer is y = a + q·w/CDF(a + w),
  where w is the flat width, the narrowest interval the quantile does not interpolate.
- It is formed scaled by FLAT_SCALE, as `flatQuantile` is, so neither the step nor the sum rounds to the subnormals
  before the end.
- It is held at or below the quantile at the smallest normal q, taken by the same zero check and search as any normal
  q, so the quantile never falls as q rises through the subnormal q and across into the normal ones. (A separate step
  down between two normal q at the equation's lower-tail / from-zero switch predates this and is tracked apart.)
- An end at or beyond LINEAR_REACH from 0 is its own root, since the step is below half its unit.

## Accuracy

The slope carries the CDF's own error of a few units, so the result is mpmath's double or a near neighbour. A
generated comparison against mpmath roots, run as a scratch check, found the worst case no farther off than the old
search's, and far fewer misses where the root is a few steps wide or a is a subnormal.

## Tests

- The issue's rows and others go in `tests/tools/generate_truncnorm_narrow_reference.py`'s EXTREMES: a few steps
  from 0, from a negative subnormal and from a positive one; a full-width subnormal root; q just below the smallest
  normal; and an end beyond LINEAR_REACH.
- In tests/engine/test_truncnormNarrow.ts every ppf row with q below 2^-1000 is now mpmath's double exactly, on
  either side of -1.
- The monotone sweep across the smallest normal q covers the new intervals.
