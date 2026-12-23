# A matrix argument's called table keeps its blank cells (#426)

## Problem

`matrixArg` read a call (`TAKE`, `DROP`, `SORT`, …) through `getRangeGrid`, which gives a blank element as 0, so
`=MMULT(TAKE(A1:A2,1),1)` with A1 blank was 0 where `=MMULT(A1,1)` is `#VALUE!`.

## Fix

`matrixArg` reads a call through `getCalledTableKeepingBlanks`. A blank element is not a number, so it answers
`#VALUE!` as a blank cell written out does. References and single values are read as before. Every caller of
`matrixArg` (MMULT, MINVERSE, MDETERM and the functions that read a matrix through it) follows.

## Scope

The same reading in other readers that refuse a blank (the series readers, LINEST) is #477.

## Tests

`tests/engine/test_matrixFunctions.ts`: a blank a call answers is `#VALUE!` (TAKE, DROP, SORT, either MMULT
argument, MINVERSE, MDETERM), and the numbers of a call's table are read as written.
