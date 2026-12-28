# fix: TAYLOR reads a function call on its argument's bounds where the argument lost a coefficient (part of #737)

## Problem

A function call reads its argument's plain coefficients as exact, even where the guard (#618) kept one that it does not
trust. `=TAYLOR(LAMBDA(x,EXP(700+2^-550*2^-550*x)),0,1)` answers e^700 and 0, where the true x coefficient is
e^700·2^−1100: the argument's x coefficient, 2^−1100, rounded to 0, and EXP lifts it.

## Design (Codex consultation on #737, issuecomment-8134872340)

- Same-index taint is unsound (`1E300*COS(1E-200*1E-200*x+x^2)` loses x³ from x¹), and refusing every untrusted read
  throws away right answers (`EXP(2^-550*2^-550*x)` → 1, 0). So the call's recurrence is worked again on the argument's
  bounded view, from the same reading (`SeriesView.trusted` and `bounds()`).
- Every output coefficient from the first lost argument coefficient on is checked against that bound
  (`boundKeepsPlain`), normal ones included. A failed check refuses the call. A kept coefficient is carried through its
  bound unless it is exact there, or a normal double the bound rounds to: a function's normal coefficient is read as
  exact, as its own view reads it, unless the lost argument moved it.
- Coefficients before the first loss are read through the call's own view (`functionView`), as before.
- Only an argument whose start is trusted has a route. A lost start (`1E300*SIN(2^-550*2^-550+x)`) changes every
  coefficient and needs its own enclosure; it stays outstanding on #737. A route that bounds nothing fails closed.
- The capability is a reading of its own (route names `nestedRouteName(name)`, which no worksheet function has), after
  the existing generations, so every refusal they make stays.

## Staging (owner's decision)

1. Pure helpers: `boundedExpSeries` and `boundedSineCosine` take the argument's bounds for a₁, a₂, …;
   `nestedCallKept` in `taylor-nested-bounds.ts`.
2. Integration for EXP, SIN, COS, SINH and COSH: one new generation, read by `keptOf` in `taylor-mode.ts`. Its cost
   against main is measured in the PR.
3. Later groups (LN/LOG/LOG10 and the circular quotients; SQRT and the inverse functions; TANH; powers; lost starts)
   each add helpers, then join a grouped integration with a generation of their own. Until then they stay outstanding.

## Out of scope

- `1*EXP(-745+1E300*x)`: EXP's own recurrence from a subnormal start (#852).
- Cancellations of equal calls whose lost coefficients carry independent bounds are `#NUM!` (#796's convention).

## Tests

- `tests/engine/test_taylorNestedBounds.ts`: the bounded recurrences read exact argument bounds as before; nestedCallKept
  refuses a lift, keeps and carries an unlifted loss, keeps a structural zero, reads a kept normal coefficient as exact,
  reads earlier coefficients through the call's view, fails closed, and has no route for a lost start.
- Integration: Codex's fixtures 6.1–6.7, 6.10–6.12 as formulas.
