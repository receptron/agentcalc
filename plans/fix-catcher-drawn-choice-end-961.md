# fix: a catcher or choosing call over a range ending at a drawn choice decides it once (#961)

## Problem

With A1:A5 holding 2, 5, 7, 11, 13, `=IFERROR(IF(RAND()<2,INDEX(A1:C2,1,1)):A3,99)` decided its condition twice, where
`=LET(r,RAND(),IFERROR(IF(r<2,INDEX(A1:C2,1,1)):A3,99))` and the same choice passing a written reference
(`IF(RAND()<2,A1)`) decide it once. The same held for IFNA, and for IF, IFS, CHOOSE or SWITCH reading such a range as a
deciding argument.

Cause: the choice passes a call that may answer a table (INDEX, TAKE), so the scan in `arrayExpression.ts` counts the
choice as an array operand of the catcher, though it stands as a range end. The lift (`evaluator.ts` →
`evaluateCallOverArrays`) calculated it once to see its shape, found one value and no range, and fell back to the
catcher's own reading. That reading asks for the whole argument (`IF(…):A3`), which the lift never kept, so it read the
argument again through `choiceRanges.ts` and decided the choice a second time.

## Change

Permitted, and nothing else (`drawnChoiceEnds.ts` `readsDrawnChoiceEnds`, pure): the call is IFERROR, IFNA, IF, IFS,
CHOOSE or SWITCH, given an argument count it takes, naming no sheet, written as the cell's whole formula
(`standsAsWholeFormula`, a logical's spelling aside); and every operand the lift found is a drawn choice ending a range
beside one cell:

- the operand's argument, brackets aside, is the choice and one cell joined by `:` in either order, the choice
  bracketed or not, no space beside `:` in the evaluator's call text (it closes spaces written around `:` first);
- the cell at the range's other end lies on the sheet;
- the choice is an IF, IFS, CHOOSE or SWITCH, every call in it touching its bracket and given a count it takes, whose
  first argument calls RAND or RANDBETWEEN and nothing else (cells, numbers and logicals beside; no range, sheet, spill,
  percent, array constant or table column);
- every argument the choice may answer (IF's and CHOOSE's arms, IFS's values, SWITCH's results and default) picks one
  cell by its text (`oneCellArm.ts` `picksOneCell`, pure), written with no brackets around it or its source: a cell on
  the sheet, or an INDEX of one written reference at whole-number positions written as such answering one cell of it;
- each of its other arguments (later conditions, case values) is one value written as such: a number, a logical, a
  string, or one cell on the sheet, unbracketed;
- each of the reader's own other arguments is one value written as such too;
- every area the call reads directly holds only written values, away from the formula's own cell, small enough to be
  told without calculating (`choiceRanges.ts` `holdsOnlyValues`, the check a catcher chain's box already passes): the
  box from each picked cell to the range's other end, and each cell written in the decider,
  the conditions and case values, and the reader's other arguments. So no formula the call reaches can read the
  formula back. An INDEX's source is not read, as the engine reads only the cell it picks.

Such a call is not probed (`arrayEvaluation.ts` `evaluateCallOverArrays` answers null at once, through `liftedOnce.ts`
`readsChoiceEndsItself`): it reads its arguments itself, as it does the same choice passing a written reference, which
the lift never finds. Anything else is probed as on main.

## Answers

Where every draw goes the same way, the rows the rule reaches keep main's answer and spill. Where main's second draw went the other way, main answered from that second decision; the call now answers from its first, as the written cell does (scripted 0.1 then 0.9, `IFERROR(IF(RAND()<0.5,INDEX(A1:A2,1),A2):A1,99)` answered 99 on main and answers 2 now, as with A1 written). Otherwise: an arm that may answer a table, a value or a calculated slice is
refused, and so is a later condition or case value that may be a table, so its spill, its blocked `#SPILL!` and its
draws stay as on main.

Where any of those areas holds a formula or the formula's own cell, the call is probed as on main, so a loop through it
answers and draws as on main.

## Draws

Where the choice answers a cell, the formula now decides it once per calculation of the cell, as the same choice
passing the cell it picks written does and as the LET form does (a cycle through the formula's own cell calculates it
again, drawing anew each time, as the written cell does). A reader that never reaches the range (a later IFS condition)
draws nothing for it, as the written cell does, where the LET form draws its binding.

## Left out

- A call read as a piece of a larger formula (`SUMPRODUCT(IFERROR(…))`, a LET around the catcher): its probe is kept.
- A chosen argument that draws, a decider reading anything but RAND, RANDBETWEEN, cells and literals, a range whose
  other end is no plain cell, and a formula naming a sheet: probed as before.
- A call reaching a formula or the formula's own cell through any area it reads directly (a pick holding `=C1`, a range
  ending at the own cell, a decider, condition, case or fallback naming a formula cell): a loop through it is read more often by the catcher's own reading than by the written cell, so it keeps
  main's probe.
- A TAKE or DROP arm, even one slicing one cell: after a decision that answers no cell, the engine decides the choice
  anew and then reads the slice through the choice once more, a third draw the written cell does not take, so it keeps
  main's probe. An INDEX pick is read as a reference there and draws as the written cell does. A bracketed arm
  (`(INDEX(A1:A2,1))`, `(A1)`) is retried by the engine with its brackets and draws that third time too, so it keeps
  main's probe as well.
- A choice that answers no cell (IF without an else taking it, an IFS or SWITCH matching nothing, CHOOSE out of range)
  now draws as the same choice passing written cells does, which still decides it again: that is #606.
- A chosen OFFSET (no INDEX pick) and a decider reading the formula's own cell (`RAND()<C1`, an area holding it) are
  refused, so they keep main's answers and draws.

## Tests

`tests/engine/test_drawnChoiceEnds.ts`: the issue's rows against their LET form; generated readers × range shapes ×
drawn choices × passed INDEX, iterating or not, drawing as the LET form and answering as the same choice
passing the cell it picks written; scripted decisions both ways, with C2 empty and blocked, against the written cell;
choices that may answer no cell under changing scripts against the written cell; slices pinned at main;
table, value and calculated arms pinned with their spill and blocked spill; `readsDrawnChoiceEnds`, `isDrawnChoice`,
`endsRangeBesideCell` and `standsAsWholeFormula` both ways. `tests/engine/test_oneCellArm.ts`: `picksOneCell` both
ways.
