# fix: a grouped intersection that ends a range extends the range (#1007)

## Problem

With A1:A5 = 1..5 and B1:B5 = 10..50, `=ROWS((A2:A5 A1:B3):A4)` answered 2 where Excel answers 3, and
`=ROWS(A1:B2 (A2:A5 A1:B3):A4)` answered 2 where Excel answers 1. In `calculator.ts` `readAsExcel` the passes that
unbracket a range end (`withRangeOperandBracketsDropped`) and bound a range chain (`withRangeChainsBounded`) run before
the intersection writer (`withIntersectionsWritten`). The group is written as its overlap (`(A2:A3):A4`) only after
those passes, so the bracket stays beside `:` and the evaluator reads the overlap alone, the `:A4` dropped. The same
text typed directly (`=ROWS((A2:A3):A4)`) answers 3, since the earlier passes see it.

## Target

Excel reads the group as a reference the `:` extends: `(A2:A5 A1:B3):A4` is `A2:A3:A4`, the rectangle `A2:A4`.

## Rule (what is permitted)

The read is taken once more on its own output (`groupedRangeEnds.ts` `withGroupedRangeEndsRead`, called from
`calculator.ts` `cellReadAsExcel`), so the earlier passes see the written overlap. This is permitted only for a cell
formula, as written in the sheet, with names and tables writing nothing into it (`mayReadGroupedRangeEndsAgain`):

- written only of letters, digits, `$`, brackets, commas, `:` and spaces: no operator, text, sheet, array, `@`, `#`
  or line break;
- every word a function's name touching its bracket, a written number, or an A1-style cell no function is named as (so
  a `LET` name, a logical, a whole row or column, a defined name, an R1C1 cell and a spaced call refuse);
- holding a bracket that only groups, beside `:`, whose inside is an intersection of references: a space between
  operands, no comma and no call;
- and the first read wrote no error (`#NULL!` of a missed overlap anywhere, `#NAME?` of an off-grid reference): then
  the first read stands.

Anything else reads as before, the first read alone.

## Shared code

`groupsBesideRange` moves from `endIntersections.ts` to `groupedRangeEnds.ts` and returns the pairs it finds;
`endIntersections.ts` refuses where any is found, as before. `isGridCellWord` moves to `excelGrid.ts`, used by both.
The permit `mayWriteEndIntersections` was compared old against new over generated formulas with no difference.

## Tests

- `tests/engine/test_groupedRangeEnds.ts`: the permit in both directions, the pairs found, and the error guard.
- `tests/engine/test_groupedRangeEndsRead.ts`: the issue's formulas, siblings (the group as the first end, both ends
  grouped, nested groups, an outer intersection), formulas the permit refuses reading as before, and generated
  formulas answering as the same formula with the overlap written bare.

## Left out

A grouped intersection of whole rows or columns (`(A:A 2:2):A4`), a sheet-qualified one, a union or call inside the
group, and a formula whose first read wrote an error read as before.
