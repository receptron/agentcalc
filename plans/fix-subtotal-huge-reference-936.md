# fix: SUBTOTAL and AGGREGATE ask the places past the sheet once per row (part of #936)

## Problem

`SUBTOTAL(9,S!A1:XFD262144)` and `AGGREGATE(9,6,S!A1:XFD262144)` with S empty ran without answering, where
`SUM` answers 0 at once. `subtotalRanges.ts`'s `rangesWithout` asked every place of the reference whether to leave
it out (a nested SUBTOTAL or AGGREGATE, a hidden or filtered row, with AGGREGATE's options an error cell), before
the sparse read, so the cost was one check per place.

## Rule

A place past the sheet holds no formula, value or error, and reading it calculates nothing, once no table can still
spill into it (`EvaluatorContext.blankPastSheet`, the test the row-local reads already use). Such a place is left
out only by its row's hiding, so every such place of a row is left out exactly as the first one is, except the cell
being calculated, which is never left out (it can be past the sheet when it lies on a namesake sheet, so it is always
asked on its own).

## Scope

Only a reference on a sheet that exists and into which no table can still spill. Where a table is pending (the calling
formula itself on its own sheet, a SEQUENCE above-left of the reference) each check has side effects in the spill
tracker (a read noted per place for a table being calculated, a probe that calculates), so every place is still asked
as before; bounding that needs an area-level note in the spill tracker. A missing sheet is also still asked place by
place (`blankPastSheet` answers null for it). Both stay on #936.

What is bounded is the number of checks: at most a few skip checks and past-sheet questions per row of the reference,
plus one per stored place, where main asked one per place. The cost of each check is as on main and depends on the
rest of the workbook: the spill-candidate lookup behind `blankPastSheet` and `ensureSpillsReaching` grows with the
formulas that may spill, and the sheet-name resolution behind `rowHidingReader` with the workbook's sheets. Bounding
those is a change to `sheetSpills.ts` and to sheet-name resolution, left on #936. The cell being calculated is matched
apart by its coordinates alone, which can add a check or two to a row of another sheet, never change one.

## Change

- `subtotalRanges.ts` `rangesWithout(ref, isSkipped, blankAt)`: per row, when `blankAt` holds at the row's last place
  (so no table can spill into the row up to there), the first place past the sheet is found by bisection and the
  places from it on are asked once, at that first place, split around the cell being calculated. Every other place
  is asked as before, in the same order, and the ranges handed on are the same strings. With no `pastSheet` every
  place is asked. The checks run directly under `Array.some`, so a chain of AGGREGATE cells reading each other holds
  no more stack per cell than before; in the second pass the names are mapped through the check before the runs are
  built, for the same reason.
- `rowSpanIndex.ts`: a sheet's hidden and filtered spans sorted and joined where they overlap, so a row's hiding is a
  binary search; `hiddenRows.ts` `rowHidingReader` joins each sheet's spans once per reader. A sheet hiding every
  other row otherwise costs a scan of its spans for each row of the reference.
- `functions/keptSubtotalRanges.ts` `pastSheetOf`: the context's `blankPastSheet` and the cell being calculated;
  SUBTOTAL and AGGREGATE (both forms) hand it to `rangesWithout`.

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
