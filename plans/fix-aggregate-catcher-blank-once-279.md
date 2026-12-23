# fix: a catcher's blank element is decided once when read as a reference (#279, case 5)

## Problem

`chosenReading` (chosenReading.ts) decides IFERROR and IFNA by reading their first argument once. When that argument
answered a blank element, it returned the argument as written, so the reference walk (`argumentReading` through
`classifyingChoice`) calculated it again: with A1:A4 = 1..4,
`=AGGREGATE(14,4,A1:A4,IFERROR(IF(RAND()>0.2,INDEX(EXPAND({1;2},3,1,),3),1),9))` drew twice, and its k came from the
second draw.

## Decision (case 5 of the Codex consult posted on #279)

- The argument reading a catcher answers carries `answeredBlank` when its first argument answered a blank element
  while deciding. Readers taking the argument as written (SUM, AVERAGE, … through `chosenOf`) are unchanged: a blank
  is not a zero to AVERAGE, as `test_blankElementAggregate.ts` pins.
- `classifyingChoice` (functions/chosenArgument.ts), the reference walk's reader, answers such an argument as the
  blank element value only where the decision is settled (no LET, LAMBDA, range operator or spill was evaluated, and
  no lifted operand shapes the call); otherwise it keeps reading the argument as before.

## Verification

- `tests/engine/test_catcherBlankReadOnce.ts`: IFERROR and IFNA, RAND scripted, blank chosen → one draw and #NUM!
  for LARGE with k zero, value chosen → one draw and 4; AVERAGE, AGGREGATE 1, ISREF, COUNTBLANK, AGGREGATE 15 and a
  blank cell through IF answer as on main. The blank cases fail on main; the others pass there.
- `tests/engine/test_chosenValueInAggregates.ts`: the pure reading now carries `answeredBlank`.
- Old against new over generated catchers answering a blank or not (INDEX of EXPAND, blank cells, FILTER, XLOOKUP,
  LET, CHOOSE, nested catchers) inside AGGREGATE 1–19, ISREF, SHEET, ROW, COLUMN, CELL, SUBTOTAL, ISFORMULA,
  FORMULATEXT, AVERAGE, COUNT, COUNTA, COUNTBLANK, SUM, N, T, TYPE, ISBLANK, LARGE, ROWS, OFFSET, INDEX, AREAS, IF:
  identical values and sheet errors.

## Left open

A catcher whose decision is not settled still reads its argument again. The other cases of #279 are separate PRs.
