# fix: XLOOKUP's picker searches the empty cell an IFNA or IFERROR names (#667)

## Problem

Alone, `=XLOOKUP(1,IFNA(A4,0),B4,99,1)` with A4 empty answers 40: the evaluator hands the lookup array on as the empty
cell A4 (`answeredReferences.ts` `blankChosenBy`), and a blank sorts after every value. Under an aggregate the call is
answered by XLOOKUP's picker (`xlookupChosenArgument`), which searched `IFNA(A4,0)` as written, so `SUM(…)` answered 99.

## Fix

Read from the text only, so the picker calculates nothing ahead; it reads the named cell once, which lays out a spill
reaching it first, as the call alone does:

- `functions/literalChoice.ts` `cellNamed`: the one cell a text names through brackets, IF or CHOOSE decided by a
  literal, and IFERROR or IFNA around such a text, in any nesting. An empty cell holds no error, so a catcher answers it.
- `functions/xlookup.ts` `searchedWith`: the lookup array is searched as its literal reference or as the empty cell
  `cellNamed` gives; the lookup value is handed on as its empty cell beside an array searched as a reference. A blank
  lookup value matches a blank cell and a written one its value, so an array newly read as its empty cell is read so
  only beside a lookup value that is a literal, a cell named through brackets and literal choices, or a text
  `cellNamed` shows to answer an empty cell (that cell is then handed on). A catcher around a filled cell is not
  followed there: around a cell holding an error it answers its fallback. Beside any other lookup value (a
  calculation, `IF(A1=1,A4)`, `IFNA(A3,A4)`) both stay written, as on main. A bare cell, and a lookup value beside an
  array that is no reference, are not probed.
- A return array whose text names a missing sheet in any branch leaves the call whole, as it answers `#REF!` alone
  whatever it picks; checking only the resolved reference let a newly picked hit hide it.
- A miss without a fallback is left to the whole call, as on main: the picker cannot tell a provisional miss (both
  arguments left written) from a final one. Under an aggregate that reads the arguments again, as main does for every
  such miss.

## Out of scope

A lookup array reaching an empty cell through a calculation (`IFNA(OFFSET(A1,3,0),0)`, `IFERROR(INDEX(A1:A4,4),0)`,
`LET(x,A4,x)`, `IF(A1=1,A4)`, `IFS`, `SWITCH`), or beside a calculated lookup value, is still searched as written
under an aggregate, as on main: telling
that it reaches the cell needs that calculation, ahead of the call. #784.

A lookup array that answers one value and no reference (`XLOOKUP(1,1,B4,99)`, `MATCH(1,1,0)`, `IFNA(A3,0)` with A3
filled) is read as no cell, alone and under an aggregate alike: #776.

## Tests

`tests/engine/test_xlookupPickedBlankCell.ts`: each catcher naming A4, alone and under `SUM`, in match modes 1 and -1;
a lookup value naming A4, through literal choices and catchers, beside arrays searched as references and beside one
searched as written; a calculated lookup value declining the read; filled cells, ranges,
a missing sheet, a table and a miss without a fallback alike in both.
