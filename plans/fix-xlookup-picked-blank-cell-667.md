# fix: XLOOKUP's picker searches the empty cell an IFNA or IFERROR names (#667)

## Problem

Alone, `=XLOOKUP(1,IFNA(A4,0),B4,99,1)` with A4 empty answers 40: the evaluator hands the lookup array on as the empty
cell A4 (`answeredReferences.ts` `blankChosenBy`), and a blank sorts after every value. Under an aggregate the call is
answered by XLOOKUP's picker (`xlookupChosenArgument`), which searched `IFNA(A4,0)` as written, so `SUM(…)` answered 99.

## Fix

Read from the text only, so the picker still calculates nothing ahead:

- `functions/literalChoice.ts` `emptyCellNamed`: the one empty cell a text names through brackets, IF or CHOOSE decided
  by a literal (`literallyChosenReference`), or through an IFERROR or IFNA around such a text, nested catchers included.
  An empty cell holds no error, so the catcher answers it.
- `functions/xlookup.ts` `searchedWith`: the lookup array is searched as its literal reference or as that empty cell.
  The lookup value is handed on as the empty cell it names only beside a lookup array searched as a reference: a blank
  lookup value matches a blank cell and a written one its value, so the two are read as cells together or as written
  together, as the call alone compares them.

## Out of scope

A lookup array reaching an empty cell through a calculation (`IFNA(OFFSET(A1,3,0),0)`, `IFERROR(INDEX(A1:A4,4),0)`,
`LET(x,A4,x)`, `IF(A1=1,A4)`, `IFS`, `SWITCH`) is still searched as written under an aggregate, as on main: telling
that it reaches the cell needs that calculation, ahead of the call. #784.

A lookup array that answers one value and no reference (`XLOOKUP(1,1,B4,99)`, `MATCH(1,1,0)`, `IFNA(A3,0)` with A3
filled) is read as no cell, alone and under an aggregate alike: #776.

## Tests

`tests/engine/test_xlookupPickedBlankCell.ts`: each catcher naming A4, alone and under `SUM`, in match modes 1 and -1;
a lookup value naming A4 beside arrays searched as references and beside one searched as written; filled cells, ranges,
a missing sheet, a table and a miss without a fallback alike in both.
