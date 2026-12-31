# fix: SUBTOTAL and AGGREGATE hand on the rows past the sheet whole (part of #936)

## Problem

After #943, `SUBTOTAL` and `AGGREGATE` over a reference reaching past the sheet ask a few checks per row of the
reference, so `=SUBTOTAL(9,S!A1:XFD1048576)` on an empty sheet still makes millions of checks and answers in seconds,
where `SUM` answers at once. A reference to a sheet that does not exist is still asked place by place:
`=AGGREGATE(9,4,Nope!A1:XFD4096)` runs without answering, where every reading of it is `#REF!`.

## Rule

- The rows of a reference from the sheet's last row as written and as calculated on hold nothing. Where no table can
  still spill into them (`blankPastSheet` holds at their first row's first and last place; past the sheet's rows that
  answer is the same in every row), they hold nothing later either, so leaving any of their places out or keeping it
  reads the same values and notes the same reads. They are handed on as one range, asked once at their first place.
- On a sheet that does not exist, every place answers each check as the first one does (no row of it is hidden, no
  cell holds a formula, and reading any of it is `#REF!`), so the whole reference is asked once, at its first place.
- The cell being calculated is still asked on its own: where it lies in those rows, its row is cut out of them and
  read as before.
- Every other row is asked exactly as before, in the same order.

## Scope

- In: the rows wholly past the sheet, and a reference to a sheet that does not exist.
- Out (stay on #936): a table that may still spill into the reference (the calling formula itself on its own sheet,
  a `SEQUENCE` above-left of the reference), where each check notes a read or runs a probe; and the cost of each
  check growing with the workbook's spill candidates and sheets. Both need changes outside these readers.

## Change

- `rangeReading.ts` `placesPastSheet(range)`: `blankPastSheet` plus the row (within the reference) from which it lies
  past the sheet; on a sheet that does not exist, every place from the first row. Exposed on `EvaluatorContext`.
- `subtotalRanges.ts` `rangesWithout`: the rows from that row on (if blank there) are one part, asked once at its
  first place and handed on as one range unless that place is left out; the row of the cell being calculated is cut
  out of it.
- `functions/keptSubtotalRanges.ts` `pastSheetOf` reads `placesPastSheet`.

## Verification

- Old and new `rangesWithout` side by side over generated sheets and references: the same values handed on (the
  places read, in reading order, past-sheet places aside), the same checks inside the sheet.
- Main's engine and this branch's side by side over generated workbooks of SUBTOTAL and AGGREGATE below the size
  where main slows: identical workbooks.
- Tests: the issue's formulas over the whole sheet answer at once; a missing sheet answers `#REF!` at once.
