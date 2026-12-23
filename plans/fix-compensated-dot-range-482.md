# fix: compensatedDot keeps its compensation beside a far entry (#482)

## Problem

`compensatedDot` took the whole sum in order as soon as one entry was outside Dekker's range, so one far entry dropped
the compensation of every ordinary product beside it. An exactly dependent table with a far pair among ordinary entries
then passed MCD's singular-support check and `MAHALANOBIS` answered a number.

## Change

- `src/engine/functions/compensatedDot.ts`: a product whose factors are outside Dekker's range is worked from its
  factors scaled near 1 by powers of two (exact), and its product and error are scaled back; where either does not
  come back exactly (overflow, or the error falls off the grid of the smallest doubles) that one product is rounded
  once and added by `twoSum` with no product error. The sum is taken in order only when the carried total is not
  finite.
- `tests/engine/test_compensatedDot.ts`: the tests pinning the old fallback now pin the new behaviour; a generated
  property over far, ordinary and zero entries checks Dot2's bound plus one rounding on the smallest grid per product;
  the issue's table is a regression test through `MAHALANOBIS`.

## Verification

A throwaway differential harness compared the old and new function over generated dot products mixing far and
ordinary entries against an exact dot: identical in most, closer where they differ, identical non-finite results,
except rare one-ulp differences within Dot2's bound.
