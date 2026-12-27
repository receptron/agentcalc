# fix: TAYLOR bounds SQRT where a later factor lifts a lost coefficient (part of #737)

## Problem

`SQRT` is still read as exact: `1E300*SQRT(1+1E-200*x)` to order 2 answers 0 at x², where the true coefficient is
−1.25E−101.

## Design (Codex consultation on #737, the family after the circular quotients)

- `taylor-function-bounds.ts`: `boundedSquareRoot` is `boundedRecurrence` over `powerStep(a, 1/2)`, the bounded start
  and Miller's recurrence the constant power's guard already uses. A start not above 0 (no analytic root) or another
  arity leaves the plain series.
- A fourth route generation reads `SQRT` beside the earlier three, so a refusal they make stays.
- Out of scope: a call's own internal underflow (#852), nested arguments, and the later families on #737.

## Tests

`tests/engine/test_taylorFunctionUnderflow.ts`: a lifted lost coefficient, a structural zero, an equal-call cancellation,
the unlifted call, a subnormal its bound holds, the one-argument rule and the null for a start at 0, and the
generations.
