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

The read is taken again on its own output (`groupedRangeEnds.ts` `withGroupedRangeEndsRead`, called from
`calculator.ts` `cellReadAsExcel`), so the earlier passes see the written overlap. This is permitted only for a cell
formula, as written in the sheet, with names and tables writing nothing into it (`mayReadGroupedRangeEndsAgain`):

- written only of letters, digits, `$`, brackets, commas, `:` and spaces: no operator, text, sheet, array, `@`, `#`
  or line break;
- with no whole row or column anywhere (`1:2`, `A:B`, checked on the text, as `endIntersections.ts` does);
- every call one of the plain readers (`SUM`, `ROWS`, `COLUMNS`, `COUNT`, `COUNTA`, `AVERAGE`, `MIN`, `MAX`, `PRODUCT`,
  `plainDecision.ts` `READERS`, injected) with its name touching its bracket, and no call beside `:`: the read does not
  unbracket a grouped range end inside a call that is a range operand (`A1:INDEX(…,ROWS((…):A4))`), and a choosing call
  in the chain is resolved later against the written formula, which vetoes the intersection beside it;
- a `,` only between a call's arguments (no union anywhere, since a union beside the extended range reads otherwise
  than Excel's) and no bracket opening right after a `)` (an invocation, `SUM(A1)(A2)`, or a group beside a call);
- every other word a written number or an A1-style cell no function is named as (so a `LET` name, a logical, a defined
  name, an R1C1 cell and a spaced call refuse);
- holding a bracket that only groups, beside `:`, whose inside is an intersection of references: operands parted by a
  space (a space beside `:` or inside the bracket's padding parts nothing) and no call;
- with no such bracket beside `:` inside another (`((A2:A5 A1:B3):A4 A1:A5):A6`): the read does not unbracket a range
  end standing inside a group beside `:` (`=SUM(A6:(A1:A5 (A3):B4))` typed directly answers `#VALUE!` on main too);
- and no read writes an error (`#NULL!` of a missed overlap anywhere, `#NAME?` of an off-grid reference) and a third
  read changes nothing: else the first read stands.

Anything else reads as before, the first read alone.

## Shared code

`groupsBesideRange` moves from `endIntersections.ts` to `groupedRangeEnds.ts` and returns the pairs it finds;
`endIntersections.ts` refuses where any is found, as before. `isGridCellWord` and the whole-line check
(`writesWholeLine`) move to `excelGrid.ts`, used by both.
The permit `mayWriteEndIntersections` was compared old against new over generated formulas with no difference.

## Tests

- `tests/engine/test_groupedRangeEnds.ts`: the permit in both directions, the pairs found, and the error guard.
- `tests/engine/test_groupedRangeEndsRead.ts`: the issue's formulas, siblings (the group as the first end, both ends
  grouped, redundant brackets, an outer intersection, a reader beside), formulas the permit refuses reading as before
  (whole rows, a line break, nested range ends, a call beside `:` or other than a reader, with its draws, a union, an
  invocation, an error written by the first or the second read), and generated
  formulas answering as the reader over the area they read, computed by the test.

## Left out

A grouped intersection of whole rows or columns (`(A:A 2:2):A4`, `(2:5 1:3):A4`) or beside one anywhere, a
sheet-qualified one, a union or call inside the group, any call but a plain reader (`INDEX`, `IF`, `CHOOSE`), any
call beside `:`, a union anywhere, a bracket right after a `)`, a grouped range end inside another group beside `:`, and a
formula where a read writes an error read as before.
