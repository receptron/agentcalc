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

- one reference expression, or one plain reader (`SUM`, `ROWS`, `COLUMNS`, `COUNT`, `COUNTA`, `AVERAGE`, `MIN`, `MAX`,
  `PRODUCT`, `plainDecision.ts` `READERS`, injected) around the whole formula, its name touching its bracket, whose
  every argument (split at commas outside brackets) is one;
- a reference expression is A1-style cells no function is named as, joined by `:` and spaces and grouped by brackets,
  read token by token by a small grammar, so it is well formed and its stack use does not grow with the text (no empty bracket, dangling `:`): no operator, text, sheet, array, `@`, `#`, line break, number, logical, name, whole row or column, union, call, or
  bracket touching a `)` before it (an invocation, `(A1)(A2)`). Any call inside is refused because the read does not
  unbracket a grouped range end inside a call used as a range operand, a choosing call in the chain is resolved later
  against the written formula, and a scalar (`SUM(A1)`, `(1)`) intersected with the extended range reads otherwise
  than Excel's; a union beside the extended range reads otherwise than Excel's too;
- no longer than `LONGEST_PERMITTED_BODY`: the check for a group inside a group compares every pair, so a longer body
  is refused before it is read (a long written intersection keeps its answer);
- with at most `MOST_RANGE_COLONS` `:`: the second read bounds each range chain recursively, so a long chain of
  grouped ends would add stack in proportion to its length; the bound keeps the added stack a small constant, and the
  first read is taken in `cellForms` itself so a formula outside the permit runs at main's stack depth;
- holding a bracket that only groups, beside `:`, whose inside is an intersection of references: operands parted by a
  space (a space beside `:` or inside the bracket's padding parts nothing);
- with no such bracket beside `:` inside another (`((A2:A5 A1:B3):A4 A1:A5):A6`): the read does not unbracket a range
  end standing inside a group beside `:` (`=SUM(A6:(A1:A5 (A3):B4))` typed directly answers `#VALUE!` on main too);
- the second read writes no cell a function is named as (`LOF10:LOG9` bounded as `LOF9:LOG10`), which a later pass
  takes for no cell;
- and no read writes an error (`#NULL!` of a missed overlap anywhere, `#NAME?` of an off-grid reference) and a third
  read changes nothing: else the first read stands.

Anything else reads as before, the first read alone.

## Shared code

`groupsBesideRange` moves from `endIntersections.ts` to `groupedRangeEnds.ts` and returns the pairs it finds;
`endIntersections.ts` refuses where any is found, as before. It looks only at the characters beside each bracket, so
it stays linear without the early exit the boolean form had. `isGridCellWord` moves to `excelGrid.ts`, used by both.
The permit `mayWriteEndIntersections` was compared old against new over generated formulas with no difference.

## Tests

- `tests/engine/test_groupedRangeEnds.ts`: the permit in both directions, the pairs found, and the error guard.
- `tests/engine/test_groupedRangeEndsRead.ts`: the issue's formulas, siblings (the group as the first end, both ends
  grouped, redundant brackets, an outer intersection, each plain reader), formulas the permit refuses reading as before
  (whole rows, a line break, nested range ends, a number, a call, with its draws, a union, an invocation, an error
  written by the first or the second read), and generated
  formulas answering as the reader over the area they read, computed by the test.

## Left out

A grouped intersection of whole rows or columns (`(A:A 2:2):A4`, `(2:5 1:3):A4`) or beside one anywhere, a
sheet-qualified one, a number, any call but the one plain reader around the whole formula (`INDEX`, `IF`, `CHOOSE`, a
nested reader such as `SUM(…,MAX(A1))`), a union anywhere, a bracket touching a `)` before it, a grouped range end
inside another group beside `:`, and a formula where a read writes an error read as before.
