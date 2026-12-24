# fix: a choosing call decided by a draw keeps the reference it chooses (part of #228)

## Problem

A choosing call (`IF`, `IFS`, `CHOOSE`, `SWITCH`, `IFERROR`, `IFNA`) answers the reference it chooses, so a blank cell
chosen reads as blank (`blankChoice.ts`) and `ISREF`, `ROW` or `CELL` see the cell. That reading decides the call ahead
of its own evaluation, which is only done when its deciding argument answers alike when evaluated again: a draw read
ahead would be drawn twice. So `=ISBLANK(IF(ROWS(RANDARRAY(3)),A11,A1))` with A11 blank answered FALSE where
`LET(t,ROWS(RANDARRAY(3)),ISBLANK(IF(t,A11,A1)))` answers TRUE, and `IF(RAND()<2,A11,A1)&"!"` answered `0!`.
Likewise a pick (`XLOOKUP`) was read for its reference only when the whole call answers alike, so a drawing
`if_not_found` it never reads made `=ISREF(XLOOKUP(1,A1:A3,B1:B3,RAND()))` FALSE. Codex's consult on #586 made this
a prerequisite for counting unseeded `SAMPLE`, `RANDOM.DRAW` and `LHS` as draws.

## Change

- `heldDecisions.ts` (pure): `drawnDecision` finds a choosing call whose first argument may answer anew and one of whose
  other arguments may name a reference, and writes the call with a given text in that argument's place.
- `decisionsHeld.ts`: where the evaluator meets such calls — the arguments of a call it is about to run (those the
  function always reads), the call operands of an expression over arrays, and each call of an expression evaluated call
  by call — each deciding argument is evaluated once, in order, held as LET holds a bound value (`withValuesHeld`), and
  the formula evaluated again with `LET.VALUE(n)` in its place. The held value lives until that evaluation ends. The
  call then answers alike and its reference is read as for any other choice.
- `chosenArgument.ts`: a picking call is decided ahead when the arguments its pick reads answer alike, an argument read
  only when needed (`if_not_found`) left out; a picked argument that may answer anew is left to be evaluated as written.

The decision is drawn before the call's other arguments, as when bound by an outer `LET`; only the first deciding
argument is held (an `IFS`'s later conditions are read when reached, as before), and a choice inside a branch of
another choice is still read as written.

## Verification

- `tests/engine/test_drawnDecisionHeld.ts`: choices × drawn decisions against the `LET` form (answer and the draw a
  trailing `RAND()` takes), several decisions in one formula, a branch not taken, a LAMBDA called twice, XLOOKUP with a
  used and an unused drawing fallback, and `drawnDecision` on inputs it finds and inputs it refuses. Red on main.
