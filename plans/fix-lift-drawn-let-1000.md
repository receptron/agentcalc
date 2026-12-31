# fix: a lifted aggregate of a drawn choice answering a plain-reference LET is drawn once (part of #1000)

## Problem

`=SUM(SUM(IF(RAND()<0.5,LET(x,A1:A3,x),1))+A1:A2)` took RAND twice and added the answers of two different decisions,
where the same formula with `A1:A3` written in place takes one draw and answers 23 or 5. With the range written, the
held decisions (heldDecisions.ts) decide the IF once; with the LET they do not (no answer is a written reference), and
the expression over arrays then evaluated the whole formula once per element, drawing again each time.

An expression over arrays already draws a call operand once and spreads its value when the call draws by its text
(drawnOperands.ts `drawsByText`), but that scan turns away any LET, as one may hide what the text calls.

## Change

`plainLetsWritten.ts` `withPlainLetsWritten` writes each LET that passes a plain reference by its text alone
(plainLetReference.ts: every bound value a plain reference or a name bound before it, the calculation a bound name or a
plain reference) as that reference in brackets. `drawsByText` scans that text in place of the call as written, so such
a LET is read as the reference it passes and the call operand is drawn once, as with the reference written in place.

Anything else is read as on main: a LET binding a value or calling anything, one nesting a LET, one outside LET's
argument count, one spaced from its bracket, and a LAMBDA. The operand is still evaluated as written; only the scan that
decides whether it is drawn once reads the rewritten text.

## Left out (on #1000)

- A LET around the choice (`SUM(LET(x,A1:A3,IF(RAND()<0.5,x,1)))+A1:A2`) binds no plain reference as its whole
  calculation, so it is drawn per element as on main.

## Verification

- `tests/engine/test_plainLetsWritten.ts`: which LETs are written in, and which are left.
- `tests/engine/test_liftedDrawnLet.ts`: the issue's formula and its neighbours answer as the reference written in place,
  with one draw.
- A differential run of main beside the branch over generated formulas (outer lifts x aggregates x choices x references
  x LET spellings x draw sequences): every LET form answers as on main, as main's reference form, or as the operand
  bound by an outer LET (`=LET(v,<operand>,<formula with v>)`), and no formula without a LET changes. The last group is
  `ROWS`/`COLUMNS` of the choice, which reads its argument twice on main whatever is lifted; drawn once as an operand, it
  answers as the LET-bound form.
