# fix: FILTER's row-local path refuses kept rows too large to lay out (#935)

## Problem

`FILTER(S!A1:XFD262144,M!A1:A262144)` with S empty takes the row-local path (`functions/rowLocalFilter.ts`): both
arguments are read cut at the sheet's end, and each read passes the layout cap on its own. The path then copied the
array's filler row into every leading row (as many as the taller read's kept rows, plus one) before filtering. With
enough rows kept the table built is past the cap (`isTooLargeToLayOut`): `ROWS(…)` answered after seconds, the whole
formula ran out of memory, and a mask keeping one row but storing a cell far down copied every row above that cell.

## Rule

The rule of #932 (`layoutRefusal.ts`, `hugeTableAnswer.ts`): a table a function builds that is too large to lay out
answers `refusedOversizedTable`'s refusal: #SPILL! where the cell's whole formula cannot spill it, else #NUM!.

## Change

- `rowLocalFilter.ts`: the include's kept flags and its filler flag decide the kept rows (first error first, as
  before). Only the kept rows are copied, after their shape is handed to an injected refusal (pure; default lets
  every shape through). The declines (`undefined`) are unchanged.
- `array-functions.ts`: FILTER's row-local call passes `refusedOversizedTable` (both reads are already made, so no
  range is read again and nothing is evaluated first). FILTER now sets `asksSpillRoom`, read only by that refusal, so
  a whole-formula FILTER that cannot spill a table past the cap answers #SPILL!.

## Verification

- Old and new `filterRowLocal` run side by side over generated reads (shapes, fillers, errors, heights): identical.
- Main's engine and this branch's run side by side over `filterRowLocalWorkbook` seeds and wide row-local FILTERs
  below the cap: identical workbooks.
- Tests: `tests/engine/test_rowLocalFilter.ts` (the shape asked on both sides of the cap; only kept rows copied;
  error and empty answered without asking), `tests/engine/test_layoutRefusal.ts` (the issue's formulas: #NUM! past
  the cap nested and whole, #SPILL! where the cell cannot spill, the rows below the cap, one kept row of a tall mask).
