# Fix: test_taylorRangeKept's LN check at TAYLOR_RANGE_SEED=476401 (#752)

## Problem

`tests/engine/test_taylorRangeKept.ts` required every coefficient the plain recurrence keeps finite to stand bit for
bit. Since #742, `lnSeries` replaces a plain coefficient from the first step that lost digits below the normal numbers
on, unless its bound holds it, because such a plain value can be finite and wrong. At seed 476401 the plain l₂
underflowed to 0, so the plain l₆ dropped the 2·l₂·a₄ term; the engine's l₆ meets the exact reference and the plain
one does not, and the test failed on the engine being right.

## Approach

- The engine is unchanged.
- A drawn LN case may answer a finite plain coefficient with a value that meets the reference instead (within the
  tolerance, plus a grid step below the normal numbers). Products, quotients and EXP still stand bit for bit.
- The seed's case is pinned: its l₆ meets the reference, and its plain l₆ does not.

## Tests

`TAYLOR_RANGE_SEED=476401` and other seeds pass. Making `lnSeries` return the plain recurrence turns the pinned case red.
