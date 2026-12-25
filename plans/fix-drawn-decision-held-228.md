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

- `heldDecisions.ts` (pure): `drawnDecision` finds a deciding call (`IF`, `IFS`, `CHOOSE`, `SWITCH`) taking its count
  of arguments (IFS in pairs), whose first argument may answer anew and holds no such decision anywhere it reads first (then those are held, the innermost draws, so a catcher or a choice deciding a choice is not evaluated ahead of a later decision),
  whose other arguments answer alike, whose SWITCH cases and later IFS conditions are values written, no answer of which is a function, and one answer of which, by place (IF's branches, IFS's
  values, SWITCH's results and default, CHOOSE's choices), is a reference written on the grid (`A1`, `A1:B3`, `Sheet2!A1`; not `XFE1`, a name a LET may bind). Every
  other answer is taken as a value, so a choice of nothing but other answers is read as before. `decisionSpans` finds
  such decisions in the order written, among a formula's calls outside every call (looking into brackets that only
  group, leaving one beside `:`) and within the arguments a built-in function reads before it answers: a choosing
  call's (catchers included) first argument, never its branches. A call is not looked into when it fails before
  reading: a count outside the registry's bounds or its handler's own (IFS), an Analysis ToolPak function. A formula
  may hold decisions only when every sheet it names before `!` is the workbook's, read from the evaluator's tokens,
  with no 3-D span, no square bracket outside text, no `INDIRECT` (called or passed) and no `#REF!` (`sheetMentions.ts`), and that is nested
  within Excel's limit. The check is made on the cell's formula as written, names written in, before any reference is
  rewritten (`calculator.ts`), and again on the text the evaluator receives, literals converted (`internalLiterals`); a cell failing it holds nothing in any part of its calculation, LET bindings included,
  while a cell calculated on the way answers by its own formula (`heldDecisionVeto.ts`). Each evaluated text is checked
  again, for formulas evaluated outside a cell. Only names spelled as a built-in's (ASCII) are read as one. Names are read whole, in any
  script (`nameCharacters.ts`). `withDecisionsHeld` writes each with its deciding value held in place of its first
  argument.
- `decisionsHeld.ts`: at the start of each evaluation, each decision found is evaluated once, in that order, held as
  LET holds a bound value (a decider picking a reference without drawing, `XLOOKUP` finding its key, is held as that
  reference, read in turn; a decider whose only draw is a function handed by name is decided in turn as before), and the formula evaluated again with `LET.VALUE(n)` in its place; the values are released
  when that evaluation ends. A reader that refuses an argument it was handed (an unknown `CELL` info type, a
  `SUBTOTAL` function number, an odd `COUNTIFS` pair) has drawn the decision, as it has in the LET form.
- `let-lambda.ts`: a binding holds the decisions it reads the same way, pass after pass until none is left, before it
  looks for a union or a reference, so
  `LET(x,IFERROR(IF(RAND()<0.5,A11,A1),5),ISBLANK(x))` binds A11; a choice among functions is bound as written.
- `chosenArgument.ts`: a picking call is decided ahead when the arguments its pick reads answer alike, an argument read
  only when needed (`if_not_found`) left out; a picked argument that may answer anew is left to be evaluated as written.

The decisions are drawn where the evaluation reads them eagerly, ahead of the formula's other calls and in the order
written, as when an outer `LET` binds each draw held: where a choice or a catcher decides another choice, that is the
innermost draw (`ROW(IF(IFERROR(IF(RAND()<0.5,A11:A11,A1),0),A11,A1))` as `LET(u,RAND()<0.5,…)`), not the deciding
call's answer. Each held decision's deciding argument is evaluated whole when it is held, as an outer `LET` binding its value evaluates it, cells it reads included; only an argument that itself holds decisions has those held instead, the innermost first. A choice inside it that is not held, because it answers a function or a calculation, is part of the argument evaluated whole. A choice is held by its written form whatever its deciding argument answers: one decided by an array is held too, as an outer `LET` binds it, though it then answers values element by element (`SUM(RAND(),IF(IF(RAND()<0.5,{TRUE,TRUE},{FALSE,FALSE}),A1,A2))` draws the condition first). A LET binding whose value holds a union it does not answer still evaluates it twice on main (#664), so there the
held form draws once where its LET form draws twice. Left as before: a choice whose answers are calculations (`INDEX(…)`, a
catcher, another choice, a LET) rather than references written, a draw in a branch, an `IFS`'s later conditions, a
choice inside another choice's branch (#614), a formula naming a missing sheet (left to its readers, which decide the
sheet before drawing where they check sheets first), a choice whose cases or later conditions are calculations, and a choice written as a range end (#606).

## Verification

- `tests/engine/test_drawnDecisionHeld.ts`: choices × drawn decisions against the `LET` form (answer and draws), several decisions in one formula, a branch not taken, a LAMBDA called twice, value-only choices
  in their turn, calls failing before reading, XLOOKUP with a used and an unused drawing fallback, and `drawnDecision`,
  `decisionSpans`, `withDecisionsHeld`, `topLevelCalls` and `mentionsMissingSheet` on inputs they take and inputs they refuse. Draws are counted with RAND scripted, in the run that answers (`tests/engine/scriptedDraws.ts`).
