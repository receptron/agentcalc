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
- `arrayEvaluation.ts`'s `evaluateOverTables`, the one element-by-element lift for calls and operators, asks
  `hugeTableAnswer.ts`'s `refusedTableAnswer`, which now answers #SPILL! for a table the cell cannot spill and #NUM!
  for one too large to lay out, after the same reads either way: the first element, and each range's stored cells, a
  failure there left to the element that would have met it. So a refused lift finds the loops, draws and failures the
  spill refusal finds, no more and no fewer (a missing sheet inside a lift is #NUM!, as it is #SPILL! there).

- Functions that build such a table themselves, outside the lift, go through `refusedOversizedTable` in
  `hugeTableAnswer.ts`, which applies `refusedTableAnswer` only to a table too large to lay out (a table that fits is
  left as before): `MAP` and `SCAN` (`functions/let-lambda.ts`) over their elements' shape, `REDUCE` over its array,
  and `INDEX` (`functions/lookup.ts`) over a whole row, column or table selection. `MAP`, `SCAN` and `INDEX` ask the
  sheet for room (`asksSpillRoom`), so a table the cell cannot spill is #SPILL! first. `REDUCE` answers one value and
  does not. `MAP` evaluates its first element before refusing, as the lift does. `REDUCE` and `SCAN` call nothing,
  because on main their list of elements failed before the first call. `BYROW` and `BYCOL` hand the LAMBDA one line at
  a time and are left as they are.

## Tests

- `tests/engine/test_layoutRefusal.ts`: the pure rule at and past the cap, for each read kind; the issues' formulas
  answer #NUM!; readers bounded by the stored cells and blocks that fit keep their answers; a lifted table answers and
  draws as the same formula refused for spill room, with #NUM! for #SPILL!; #REF! read whole, a loop and #SPILL! come
  first; MAP, REDUCE, SCAN and a whole INDEX selection answer #NUM!, #SPILL! where the cell cannot spill (not REDUCE),
  and MAP calls its LAMBDA once first.
- `tests/engine/test_concentration.ts`: `HHI` over a `TAKE`/`DROP` of the huge reference that falls back to the whole
  reference now pins #NUM! where it pinned #ERROR!.
- `tests/engine/test_statisticalExamplesOversized.ts`: the swaps left out under #736 and #850 are swept again.
