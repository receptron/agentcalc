# docs: TAYLOR's accuracy where a coefficient's terms cancel (#504)

## Problem

The docs said TAYLOR's coefficients are "exact to rounding". A coefficient formed by chain-rule terms that nearly
cancel (x² of `SEC(0.5+x-1.4615463507000164*x^2)`, of `SIN(0.5+x+0.27315124492189526*x^2)`) carries the rounding of
those terms, which can be larger than the coefficient itself. The engine's arithmetic is the standard Taylor-mode
recurrence; the claim was wrong, not the recurrence.

## Decision

State the accuracy the recurrence has: each coefficient is exact to the rounding of the terms it sums. Working such
coefficients exactly would need exact sine, cosine and every other elementary function of a double, for every
function TAYLOR supports; refusing them would need an error bound carried through every operation. Both are far
larger than the gain on an edge case, and the issue offered the docs as the fix.

## Changes

- `docs/functions.md` (TAYLOR), the TAYLOR description in `symbolic-calculus.ts`, the headers of `taylor-mode.ts` and
  `taylor-series-math.ts`.
- `tests/engine/test_taylorCancellation.ts`: the issue's formulas answer within the rounding of their terms, and the
  first misses its small coefficient by more than itself, the stated limit. References from
  `tests/tools/generate_taylor_cancellation_reference.py`.
