# fix: a reader of a choice draws a one-cell call its decision calculated once (part of #896)

## Problem

`=COUNT(IFERROR(SORT(RAND()),4))` and `=SUM(IFERROR(SORT(RAND()),4))` drew RAND twice, and `=COUNT(IF(SORT(RAND()),1,2))`
too, where the same choice bound by `LET` draws once (and SUM answers the first draw). ROWS and ISREF over the same
catcher drew twice as well.

The reader decides the choice first (`chosenOf` → `handingChosenOf`, chosenArgument.ts). The decision calculates
`SORT(RAND())`, a one-cell table, so the choice is left undecided and taken element by element
(`evaluateCallOverArrays`), which calculates the operand again. The decision notes the call operands it calculated for
that lift to take (decidingOperands.ts, #279), but a one-cell table was noted only for a call written with literal
arguments (`hasLiteralArgumentsOnly`, #691): a call with an array, reference or call in an argument can answer one cell
where the decision keeps the shape (`SEQUENCE({2})` lifted) and more where the lift reads it as one value.

## Change

Extends the decision's handoff (decidingOperands.ts `isHandedTable`) rather than adding a second one. Stated as what is
PERMITTED (literalArgumentsCall.ts, pure, the registry injected): a one-cell table is noted as well for a call that is

- one whole call, written only with number and logical literals, the operators `+ - * / ^ & = < > %`, brackets, and calls
  whose bracket touches their name, to public built-in functions;
- every call inside it answers no table (`CALL_NAMES.answersTable`), and a comma stands only between a call's arguments;
- and names no chart or workbook-reading function (`keepsOperand`);
- brackets nest no deeper than Excel's limit (each inner call asks the registry about its whole extent);
- and it is kept (`keepDecidingOperands`) only where the choice's own reading reads it as the decision did: nothing
  stands read before it (readsNothingBefore.ts, pure, one pass: every word before it is a logical literal or the name of
  a call enclosing it; the decision may skip or reorder what does, as in `IFS(RAND()>0.5,1,SORT(RAND()),2)`), and
  it is a whole drawing argument whose drawn value the choice's keeper keeps when the lift falls back to the choice's own
  reading (`keepsDrawnArgument`), and every other argument of the choice answers alike (`evaluatesAlike`). A call that
  draws nothing saves no draw by being handed, and a handed value turns away the hold of a drawing sibling
  (liftDrawHold.ts `heldLiftDraws` refuses any handed read, as in `IF(SORT(RAND()),SORT(RANDBETWEEN(1,9))+0,0)`), so
  neither is kept; such a sibling keeps main's hold and draw count. A drawing call inside a larger argument
  (`IF(SEQUENCE(…)>0.5,1,2)`) or beside a sibling that may hand a callback (`IFERROR(SORT(RAND()),LET(z,1,z))`) would be
  drawn again by that reading after the lift took the decision's value, so it is calculated again, as on main.

No array can arise anywhere in such a call, so no part of it is lifted over one, and it answers alike whether a one-cell
table's shape is kept (the decision) or not (the lift). Anything else, a reference, a name, an array, text, an error, a
space (an intersection), a union, a call that may answer a table (`SORT(SORT(RAND()))`), a chart, is calculated again
as before. `hasLiteralArgumentsOnly` keeps its meaning and stays a permitted form of its own.

## Left out

- A choice ending a range (`SUM(IF(SORT(RAND()),1,2):A3)`): the range's own reading, unchanged.
- ROWS, COLUMNS or ISREF over a catcher whose first argument holds the call inside a larger expression
  (`ROWS(IFERROR(SORT(RAND())/0,4))`): the reference probe decides the catcher, then the whole catcher is read again.
- A choice holding the call inside a larger argument (`SUM(IF(SORT(RAND())>0.5,1,2))`), beside a sibling that may hand
  a callback, or written twice (`IFERROR(X,X)`): read as on main (the choice's own fallback reads it again; #968).
- A choice the evaluator rewrites before taking it element by element (`IFERROR(SORT(RAND()),INDEX(A1,1))`): the
  `CHOICE` key is not renamed across the rewrite, so the kept value is missed, as main already misses a kept multi-cell
  table there (#985).

## Verification

- `tests/engine/test_choiceReaderDrawOnce.ts`: the issue's rows; a grid of drawing calls × choices × readers answering
  and drawing as the same choice bound by `LET`; the same grid for calls that draw nothing; refused forms and the
  left-out readers pinned at main's answers and draws. Reverting the widening fails the issue rows and the drawing grid.
- `tests/engine/test_literalArgumentsCall.ts`: `isLiftedOverNothing` in both directions, the injected tests asked of
  every inner call, a long expression walked without overflow.
- Differential against origin/main over a generated corpus (drawing and non-drawing operands × choosers × readers):
  every changed formula draws fewer than on main, and no formula that draws nothing changes its answer.
  `hasLiteralArgumentsOnly` rewritten over the shared `wholeCall`, compared with the old one over generated texts: no
  difference.
