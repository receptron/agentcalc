# fix: a reference too large to lay out, read as a value, answers #NUM! (#736, #850)

## Problem

A reference too large to lay out (`H` = `S!A1:XFD262144` on an empty sheet) answered #ERROR! or ran without answering
wherever it was read as a value rather than by a reader of stored cells:

- in a slot reading one value (`PROB`'s upper bound, `CORREL.TEST`'s third argument, `ENTROPY`'s base): the dense range
  read built one value per place and failed with a JavaScript `RangeError`, shown as #ERROR!;
- lifted element by element (`ROUND(1,H)`, `NORM.DIST(1,0,1,H)`, `INTERP(H,…)`, `LARGE({1;2;3},H)`) or under an operator
  (`H+1`, `CUMPROD(1+H)`): the lift built the whole table, which did not finish;
- as an array value (`=H`, `TRANSPOSE(H)` nested in `ROWS`, `SUM`, `INDEX`, `MMULT`): the same dense read, #ERROR!.

## Decision

The owner chose #NUM!, the layout cap's answer (`oversizedBlock.ts`, `completeRows.ts`), for every such read.

## Change

One rule, `src/engine/layoutRefusal.ts` (pure): a table of more places than `isTooLargeToLayOut` allows is refused,
and a range read is refused only when it keeps one value per place (not the numeric read, not the read skipping
blanks, which are bounded by the stored cells). Two callers consult it:

- `rangeReading.ts`'s `collectRangeValues`, the one dense read every value path goes through, throws the refusal's
  #NUM! after reading the stored cells, so a loop through the reading cell is still found; a missing sheet fails
  earlier with #REF!.
- `arrayEvaluation.ts`'s `evaluateOverTables`, the one element-by-element lift for calls and operators, answers #NUM!
  after the spill refusal (`refusesTableAnswer`), through `refusesLayingOut` in `hugeTableAnswer.ts`, which first reads
  each range's stored cells (a missing sheet's #REF!, a loop).

## Tests

- `tests/engine/test_layoutRefusal.ts`: the pure rule at and past the cap, for each read kind; the issues' formulas
  answer #NUM!; readers bounded by the stored cells and blocks that fit keep their answers; #REF!, a loop and #SPILL!
  come first.
- `tests/engine/test_statisticalExamplesOversized.ts`: the swaps left out under #736 and #850 are swept again.
