# Fix: a function's coefficient below the doubles lifted by a later factor (#737, first part)

## Problem

#618's guard (`rangeGuard`, taylor-mode.ts) reads a function call's coefficients through `plainView`, trusted and taken
as exact. A function rightly answers 0, or a subnormal with few digits, for a coefficient below the normal doubles; a
later large factor lifted that value as if exact (`1E300*EXP(-800+x)` answered 0 where the true coefficient is a normal
double).

## Approach (settled with Codex: option C, keep-or-refuse)

- `taylor-function-bounds.ts` (pure): `functionView` gives EXP, LN, SIN, COS, SINH and COSH a view built from the
  rule's own scaled recurrence with bounds (`boundedExpSeries`, `boundedLnSeries`, `boundedSineCosine`, on the existing
  `expTerms`, `lnTerms`, `sineCosineTerms` and the now exported `boundedRecurrence`).
- A coefficient that is 0 or below the normal doubles is trusted only where that route shows it an exact 0 (a
  structural zero, such as SIN's even coefficients at 0), or bounds it not at all (past the route's exponent range,
  below any value a lift by doubles brings back). Otherwise consumers carry it by its bound, and #618's
  `rangeKeptOperation` keeps their plain answer within the bound or refuses it (#NUM!).
- Every other coefficient stays exact, as before. The view is worked only when a coefficient may have been lost.
- EXP's view is null where its start is past the exact reduction, so no unsupported start reads as an exact 0.

## Left for later parts of #737

TAN, COT, SEC, CSC, LOG, LOG10, SQRT and constant powers, variable powers, TANH and the inverse functions; a call whose
argument itself carries a lost coefficient (the scaled terms read the argument's coefficients as exact); recovering the
lifted value instead of refusing it.

## Tests

`tests/engine/test_taylorFunctionUnderflow.ts`: the issue's four formulas and their mirrored forms answer #NUM!; a lifted
subnormal is refused; structural zeros of SIN, COS, SINH, COSH, EXP and LN of a constant stay exact through several
orders; a coefficient past the route's range stands; a lift the bound vouches for stands; `functionView`'s cases in
both directions.
