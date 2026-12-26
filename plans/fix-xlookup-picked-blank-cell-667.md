# fix: XLOOKUP's picker searches the empty cell a call answers (#667)

## Problem

Alone, `=XLOOKUP(1,IFNA(A4,0),B4,99,1)` with A4 empty answers 40: the evaluator hands the lookup array on as the empty
cell A4 (`answeredReferences.ts` `blankChosenBy`), and a blank sorts after every value. Under an aggregate the call is
answered by XLOOKUP's picker (`xlookupChosenArgument`), which searched `IFNA(A4,0)` as written, so `SUM(…)` answered 99.
The same split holds for every call that answers an empty cell: `IFERROR(A4,…)`, `LET(x,A4,x)`, `IF(A1=1,A4)`, `IFS`,
`SWITCH`, a catcher around `OFFSET` / `INDEX`.

## Fix

- `src/engine/blankCellAnswer.ts`: the evaluator's reading of the empty cell a call answers, moved out of
  `answeredReferences.ts` with its injected context narrowed to what it reads (`isCellEmpty`, `evaluateFormula`).
- `answeredReferences.ts` `blankChosenBy` calls it, unchanged otherwise.
- `functions/xlookup.ts` `searchedLookupArray`: after the literal choice, a lookup array answering an empty cell is
  searched as that cell, the same reading the evaluator uses, its references followed as LET's are. Only where the
  lookup array calls nothing but choosing and reference calls (IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH, LET, INDEX,
  OFFSET, INDIRECT): reaching the cell then reads cells and resolves references, so the picker still calculates
  nothing ahead. A lookup array writing a missing sheet, a bracket or an error is still searched as written.

## Out of scope

A lookup array whose choice is decided by a calculation (`IF(SUM(A1)=1,A4)`) is still searched as written under an
aggregate: probing it would calculate the decision ahead of the call.


A lookup array that answers one value and no reference (`XLOOKUP(1,1,B4,99)`, `MATCH(1,1,0)`, `IFNA(A3,0)` with A3
filled) is read as no cell, alone and under an aggregate alike: #776.

## Tests

`tests/engine/test_xlookupPickedBlankCell.ts`: each call answering A4, alone and under `SUM`, in match modes 1 and -1;
filled cells, ranges, a missing sheet and a table alike in both.
