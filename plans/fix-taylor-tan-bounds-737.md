# fix: TAYLOR bounds TAN, COT, SEC and CSC where a later factor lifts a lost coefficient (part of #737)

## Problem

`TAN`, `COT`, `SEC` and `CSC` are still read as exact after #796 and the logarithms: `1E300*SEC(1E-200*x)` to order 2
answers 0 at x², where the true coefficient is 5E−101.

## Design (Codex consultation on #737, the family after `LOG`)

- `taylor-function-bounds.ts`: `circularQuotient` divides the bounded circular sine and cosine (`boundedSineCosine`)
  with `boundedQuotientSeries`: `TAN` = s/c, `COT` = c/s, `SEC` = 1/c, `CSC` = 1/s. A divisor whose bound reaches 0 (a
  pole) or another arity leaves the plain series.
- The worksheet start (`Math.tan`, `1/Math.tan`) differs from the quotient's centre only by rounding, which the bound's
  start and reciprocal rounding hold.
- A third route generation reads the four beside the earlier two, so a refusal the earlier routes make stays.
- Out of scope: a call's own internal underflow (#852), nested arguments, and the later families on #737.

## Tests

`tests/engine/test_taylorFunctionUnderflow.ts`: a lifted lost coefficient of each, a lifted subnormal, structural zeros,
an equal-call cancellation, the unlifted call, a subnormal its bound holds (the circular, not the hyperbolic, pair), the
one-argument rule and pole nulls in `functionView`, and the generations.
