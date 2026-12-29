# fix: SUBTOTAL and AGGREGATE ask the places past the sheet once per row (#936)

## Problem

`SUBTOTAL(9,S!A1:XFD262144)` and `AGGREGATE(9,6,S!A1:XFD262144)` with S empty ran without answering, where
`SUM` answers 0 at once. `subtotalRanges.ts`'s `rangesWithout` asked every place of the reference whether to leave
it out (a nested SUBTOTAL or AGGREGATE, a hidden or filtered row, with AGGREGATE's options an error cell), before
the sparse read, so the cost was one check per place.

## Rule

A place past the sheet holds no formula, value or error, and reading it calculates nothing, once no table can still
spill into it (`EvaluatorContext.blankPastSheet`, the test the row-local reads already use). Such a place is left
out only by its row's hiding, so every such place of a row is left out exactly as the first one is.

## Change

- `subtotalRanges.ts` `rangesWithout(ref, isSkipped, blankAt)`: per row, when `blankAt` holds at the row's last place
  (so no table can spill into the row up to there), the first place past the sheet is found by bisection and the
  places from it on are asked once, at that first place. Every other place is asked as before, in the same order,
  and the ranges handed on are the same strings. With no `blankAt` every place is asked.
- `functions/keptSubtotalRanges.ts` `keptRanges`: hands `rangesWithout` the context's `blankPastSheet`; SUBTOTAL and
  AGGREGATE (both forms) go through it.

The cost is now bounded by the sheet's cells plus the reference's rows. Where a cell is left out, the reference is
still cut row by row as before (one range per kept run of a row), so the handed-on reads, and so the answers, are
unchanged.

## Verification

- Old and new `rangesWithout` run side by side over generated references, sheets (row lengths, pending spills,
  hidden rows, cells left out): identical ranges and the same checks, in the same order, at every place inside the
  sheet.
- Main's engine and this branch's run side by side over generated workbooks of SUBTOTAL and AGGREGATE (every option
  shape, both AGGREGATE forms, nested totals, spills, draws, errors, hidden and filtered rows, other and missing
  sheets) below the size where main stops answering: identical workbooks.
- Tests: `tests/engine/test_subtotal.ts` (one check per span past the sheet; the generated property above, kept as a
  test against the every-place answer); `tests/engine/test_subtotalOversized.ts` (the issue's formulas on an empty
  sheet, quickly; generated stored cells, nested totals and hidden rows over a reference too large to lay out answer
  as the same cells laid out).
