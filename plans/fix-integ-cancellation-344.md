# fix: INTEG.TEXT reads a cancellation of x only where the engine makes it (#344)

## Problem

The ratio reader behind INTEG.TEXT checks a part against the engine's own value only when the part is written from
numbers alone. A part with x is read exactly, so terms that cancel on paper but not in floating point are read as
cancelled: `x^(2+(0*x+0.1+0.2-0.3)*2^54)` integrates x² while the engine computes x³, and
`(C*x - 99999999999999*x + 1)` integrates x + 1 while the engine, with C = 10^14 + 1, computes 2x + 1.

## Permitted rule

Every part with x is read twice: exactly, and in doubles by the engine's own steps (a product flushes a subnormal, a
sum keeps one, a minus is the engine's), coefficient by coefficient. A reading is kept only where each exact
coefficient agrees with its double one, 0 only with 0 (the agreement numbers-only parts already use). So a
cancellation is permitted exactly when the engine's own steps make it too: `x - x`, `2*x^1 + -2*x`, `0.5 - 0.5`.

A part that disagrees is reported as such, and INTEG.TEXT answers `#N/A` for it rather than integrating it term by
term, since each term's exact text would cancel the same way the reading did.

## Scope and limits

- Coefficient by coefficient, not x by x: absorption at large |x| (`x + 1 - x` at 2^53) is the body's own rounding
  there and is not checked.
- Strict on zero: a coefficient the exact reading cancels to 0 but the engine leaves as rounding noise declines, as a
  numbers-only constant already does. A sum over a common divisor can decline for the same reason.
- A part written from numbers alone keeps its existing whole-part check and stays as written when it disagrees.

## Verification

- Old-vs-new over generated bodies (atoms with decimals, 10^14-scale constants and (0.1+0.2−0.3)·2^54, four levels
  of + − * / ^): no body changes text; the only changes are new `#N/A`, each a body with a cancellation the engine
  does not make.
- Generated INTEG.TEXT suites over several seeds.
