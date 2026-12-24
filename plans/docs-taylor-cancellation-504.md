# docs: TAYLOR's accuracy where a coefficient's terms cancel (#504)

## Problem

The docs said TAYLOR's coefficients are "exact to rounding". A coefficient formed by terms that nearly cancel (x² of
`SEC(0.5+x-1.46154635070001*x^2)`, of `SIN(0.5+x+0.273151244921895*x^2)`, of a product of two quadratics) carries the
rounding of those terms, which can be larger than the coefficient itself; and a coefficient after one that left the
doubles' range (an `EXP` whose start underflows) carries that loss. The engine's arithmetic is the standard
Taylor-mode recurrence; the claim was wrong, not the recurrence.

## Decision

State the accuracy the recurrence has: each operation rounds what it forms, so a coefficient carries the rounding of
its inputs, of the coefficients before it and of the terms it sums, relative to those and not to itself. Working such
coefficients exactly in general would need exact sine, cosine and every other elementary function of a double, for
every function TAYLOR supports (a product of two exact polynomials alone could be summed exactly, a narrow case); refusing them would need an error bound carried through every operation. Both are far
larger than the gain on an edge case, and the issue offered the docs as the fix.

## Changes

- `docs/functions.md` (TAYLOR), the TAYLOR description in `symbolic-calculus.ts`, the headers of `taylor-mode.ts` and
  `taylor-series-math.ts`. The domain sentence says "where it finds the function not analytic", and the quotient
  sentence says the constant of `TAN` and `COT` is the function's own.
- `tests/engine/test_taylorCancellation.ts`: the issue's formulas, with the literals as the worksheet reads them (15
  significant digits), answer within the rounding of their terms; a product whose terms cancel answers 0.5 where the
  coefficient is −0.5, the stated limit. References from `tests/tools/generate_taylor_cancellation_reference.py`.
