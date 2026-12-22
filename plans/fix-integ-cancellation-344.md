# fix: INTEG.TEXT reads a cancellation of x only where the engine makes it (#344)

## Problem

The ratio reader behind INTEG.TEXT checks a part against the engine's own value only when the part is written from
numbers alone. A part with x is read exactly, so terms that cancel on paper but not in floating point are read as
cancelled: `x^(2+(0*x+0.1+0.2-0.3)*2^54)` integrates x² while the engine computes x³, and
`(C*x - 99999999999999*x + 1)` integrates x + 1 while the engine, with C = 10^14 + 1, computes 2x + 1.

## Permitted rule (Codex consult: option S)

Every part is read twice: exactly, and in doubles by the engine's own steps (a product or quotient flushes a
subnormal, a sum keeps one, a minus is the engine's, a constant power is the engine's `power`). A coefficient is
*held* where its double is the one nearest its exact value and every input it came from is held.

- A constant written from numbers alone is written as a number only where it is held; otherwise the rules keep it as
  written (`(0.1+0.2)*x` → `(0.1 + 0.2)*(1/2*x^2)`), so a text split term by term computes what the body does. As an
  exponent or slope it is still read where the engine's value agrees up to rounding, as before.
- A sum that cancels past rounding (opposite contributions, result far smaller) is read only where both contributions
  and the result are held; otherwise the part *disagrees*, and INTEG.TEXT answers `#N/A` rather than integrating it
  term by term, since each term's exact text would cancel the same way.
- Over a shared bottom with x the engine adds two quotients, so a coefficient both sides give is not held.
- A whole exponent must be held; doubles are cut to the exact reading's length.

## Scope and limits

- Coefficient by coefficient, not x by x: absorption at large |x| (`x + 1 - x` at 2^53) is the body's own rounding.
- Strict: a held test can decline a body whose engine value is right by luck, and a constant from numbers alone that
  is not held now stays as written in the text instead of as a fraction.

## Verification

- Old-vs-new over generated bodies (atoms with decimals, 10^14-scale constants and (0.1+0.2−0.3)·2^54, four levels
  of + − * / ^): every changed text is checked by F' = f at several points; changes are new `#N/A` and constants kept
  as written. Run `SEED=<n> N=<count> yarn tsx <harness>` from the PR comments.
- Codex's round-1 bodies, both directions, in `tests/engine/test_symbolicIntegral.ts`.
