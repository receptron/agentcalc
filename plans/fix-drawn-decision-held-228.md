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

- `heldDecisions.ts` (pure): `drawnDecision` finds a choosing call taking its count of arguments (IFS in pairs), whose
  first argument may answer anew, whose other arguments answer alike and name no missing sheet (a missing sheet is
  decided before any draw), no answer of which is a function, and one answer
  of which, by place (IF's branches, IFS's values, SWITCH's results and default, CHOOSE's choices, a catcher's value and
  fallback), is a reference in a form taken: a reference written; INDEX / OFFSET / TAKE / DROP / TRIMRANGE /
  ANCHORARRAY over one written, or XLOOKUP returning from one written, selecting by values written; INDIRECT of values
  written; a catcher whose value is such a form; or a choosing call deciding by a value written, one of whose answers
  is. Every other form is taken as a value, so a choice answering one is read as before. A catcher is held only when
  its first argument is itself such a decision. `decisionHeld` writes the call with the held text in place of its
  first argument, holding a deciding choice's own decision instead. `topLevelCalls` lists the calls outside every call
  and array, looking into brackets that only group, but one beside `:`.
- `decisionsHeld.ts`: at the start of each evaluation, the decisions are collected in the order written, among the
  formula's calls and within the arguments a built-in function reads before it answers (a choosing call's first
  argument, never its branches). A call is not looked into when it fails before reading: a count outside the
  registry's bounds, an argument on a missing sheet, an Analysis ToolPak function. Each deciding argument is evaluated
  once, in that order, held as LET holds a bound value, and the formula evaluated again with `LET.VALUE(n)` in its
  place; the values are released when that evaluation ends. A reader that refuses an argument it was handed (an
  unknown `CELL` info type, a `SUBTOTAL` function number, an odd `COUNTIFS` pair) has drawn the decision, as it has in
  the LET form.
- `let-lambda.ts`: a binding holds its decision before it looks for a union or a reference; a choice among functions
  is bound as written, as before.
- `chosenArgument.ts`: a picking call is decided ahead when the arguments its pick reads answer alike, an argument read
  only when needed (`if_not_found`) left out; a picked argument that may answer anew is left to be evaluated as written.

The decisions are drawn where the evaluation reads them eagerly, ahead of the formula's other calls and in the order
written, as when bound by an outer `LET`. Left as before: a choice answering only values or a reference in another
form (a LET, a catcher over a calculation, an array selector), a draw in a branch, an `IFS`'s later conditions, a
choice inside another choice's branch (#614), a choice naming a missing sheet, and a choice written as a range end (#606).

## Verification

- `tests/engine/test_drawnDecisionHeld.ts`: choices × drawn decisions against the `LET` form (answer and draws), several decisions in one formula, a branch not taken, a LAMBDA called twice, value-only choices
  in their turn, calls failing before reading, XLOOKUP with a used and an unused drawing fallback, and `drawnDecision`,
  `decisionHeld` and `topLevelCalls` on inputs they take and inputs they refuse. Draws are counted with RAND scripted, in the run that answers (`tests/engine/scriptedDraws.ts`).
