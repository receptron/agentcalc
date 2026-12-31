# fix: SUBTOTAL and AGGREGATE hand on the rows past the sheet a run at a time (part of #936)

## Problem

After #943, `SUBTOTAL` and `AGGREGATE` over a reference reaching past the sheet ask a few checks per row of the
reference, so `=SUBTOTAL(9,S!A1:XFD1048576)` on an empty sheet still makes millions of checks and answers in seconds,
where `SUM` answers at once. A reference to a sheet that does not exist is still asked place by place:
`=AGGREGATE(9,4,Nope!A1:XFD4096)` runs without answering, where every reading of it is `#REF!`.

## Rule

- When the scan of a reference reaches a row from which no row holds anything as written or as calculated, and no
  spill candidate can reach that row's first or last place (`blankPastSheet`; past the sheet's rows that answer does
  not depend on the row), a check of any place from there on answers by its row's hiding alone, exactly as each
  row's first place does on main. So those rows are cut where their hiding changes (the sheet's hidden and filtered
  spans), and each run is asked once, at its first place, and kept or left out whole. The values read are the same
  places in the same order as main's row-by-row ranges.
- Where that row starts is asked when the scan reaches it, in each pass, as main asks each row: a check above may
  calculate a table that spills there (a defined name answering a table spills where no spill candidate shows it).
- On a sheet that does not exist, no row is hidden, nothing is written and reading any of it is `#REF!`, so the whole
  reference is one run.
- The cell being calculated is still asked on its own: its row is cut out of those rows and read as before.
- Every other row is asked exactly as before, in the same order.

## Scope

- In: the rows wholly past the sheet, and a reference to a sheet that does not exist.
- Out (stay on #936): a table that may still spill into the reference (the calling formula itself on its own sheet,
  a `SEQUENCE` above-left of the reference), where each check notes a read or runs a probe; and the cost of each
  check growing with the workbook's spill candidates and sheets. Both need changes outside these readers.

## Change

- `rangeReading.ts` `placesPastSheet(range)`: `blankPastSheet` plus the row (within the reference) from which it lies
  past the sheet, asked of the sheet as it stands; on a sheet that does not exist, every place from the first row.
  Exposed on `EvaluatorContext`.
- `hiddenRows.ts` `rowHidingRunEndReader`: the last row of the run of rows hidden as a cell's row is, from the sheet's
  runs of whole rows (`rowSpanIndex.ts` `wholeRowRuns`, `runEndIn`: fractional bounds hold the whole rows between them, adjoining spans are one run); `rowHidingReader` shares its sheet lookup. Exposed on
  `EvaluatorContext` as `rowHidingRunEnd`.
- `subtotalRanges.ts` `rangesWithout`: scans row by row as before until it reaches the rows past the sheet, which it
  cuts into runs of rows hidden alike, each asked once and handed on as one range.
- `functions/keptSubtotalRanges.ts` `pastSheetOf` reads both.

## Verification

- Old and new `rangesWithout` side by side over generated sheets and references: the same places read in the same
  order, the same checks inside the sheet.
- Main's engine and this branch's side by side over generated workbooks of SUBTOTAL and AGGREGATE below the size
  where main slows, defined names answering tables included: identical workbooks.
- Tests: the whole sheet answers at once as the same cells laid out; a missing sheet answers `#REF!` at once; a
  defined name spilling into a hidden row answers as on main.
