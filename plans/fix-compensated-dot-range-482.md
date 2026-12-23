# fix: compensatedDot keeps its compensation beside a far entry (#482)

## Problem

`compensatedDot` took the whole sum in order as soon as one entry was outside Dekker's range, so one far entry dropped
the compensation of every ordinary product beside it. An exactly dependent table with a far pair among ordinary entries
then passed MCD's singular-support check and `MAHALANOBIS` answered a number.

## Change

- `src/engine/functions/compensatedDot.ts`: a product whose factors are outside Dekker's range is worked from its
  factors scaled near 1 by powers of two (exact), and its product and error are scaled back. Where the product does
  not come back exactly (overflow or underflow) it is rounded once with no error; where only the error falls off the
  grid of the smallest doubles, the error is rounded once and kept. A zero factor gives an exact zero product without
  splitting the other. An addition whose plain error term overflows at the top of the range takes the larger addend
  first. The sum is taken in order only when the carried total is not finite.
- Spreads of data past 2^±480 now answer the in-range answer scaled by the same power of two wherever that scaling
  is exact along the way (Dot2 commutes with it; a residual that loses bits on the grid does not), which supersedes #329's promise of main's bits there: the plain sum it kept is sometimes one unit
  better, sometimes one unit worse.
- `tests/engine/test_compensatedDot.ts`: the tests pinning the old fallback now pin the new behaviour; a generated
  property over far, ordinary and zero entries checks Dot2's bound plus one rounding on the smallest grid per product;
  the issue's table is a regression test through `MAHALANOBIS`.

## Left out

- The Hamilton filter's second projection, of rounded residuals, can move an accurate first fit by a few percent of a
  tiny trend; main does the same for in-range data, so it is filed separately rather than fixed here.

## Verification

A throwaway differential harness compared the old and new function over generated dot products mixing far and
ordinary entries against an exact dot: identical in most, closer where they differ, identical non-finite results,
except rare one-ulp differences within Dot2's bound.
