# fix: SUBTOTAL and AGGREGATE ask a span past the sheet once where a table being calculated may spill (part of #936)

## Problem

After #1033, `SUBTOTAL` and `AGGREGATE` ask the places past the sheet once per span (and the rows wholly past it once
per run of rows hidden alike) only where no table still to be calculated could spill there. AGGREGATE's array form
(14-19) is itself such a table: on its own sheet, `=AGGREGATE(14,6,A2:XFD4097,1)` in A1 makes every place below and
right of A1 one the formula may spill into, so every place is checked and it runs without answering. The same holds
for a table that reads the formula (a `SEQUENCE` sized by it), whose early calculation is undone.

## Rule

- A check of a blank place past the sheet, where every table not yet calculated that may spill there is being
  calculated or waits for cells that are, calculates nothing: reading the place notes a read by each such table, for
  loop detection, and nothing else. Every place of a span past the sheet makes that same check (same row hiding, same
  blank cell), so asking the span at its first place, with that read standing for a read of every place of the span,
  notes what main's place-by-place checks note. A table spills right and down, so the part of the span it cannot
  reach changes nothing its read is asked.
- The read of the first place stands for the span only while the scan asks that part, and only for a read from the
  calculation as it stands: a formula a check calculated reading the same cell reads that cell alone.
- A table the read would calculate (a probe) still makes every place it may reach a place asked on its own, as on
  main. The cell being calculated is still asked on its own.
- A row's places inside the sheet are checked before where its places past the sheet start is asked again: a check
  there may calculate a cell whose defined name answers a table, which spills into the row though no spill candidate
  shows it. Where that start moved, the rest of the row is asked place by place. This also applies where no table is
  pending: there main cut the row before checking it, so `=AGGREGATE(9,6,S!A2:C2)` with S!A2 `=MyArray` (`{1,2,#N/A}`)
  answered #N/A where asking every place answers 3.

## Scope

- In: a table being calculated, or waiting for cells that are, that may spill into the reference: the calling
  formula on its own sheet, and tables that read it.
- Out (stays on #936): the cost of each check growing with the workbook's spill candidates and sheets.

## Change

- `sheetSpills.ts`: `spillsProbedReaching` (a table a read would calculate may spill into a cell) and
  `readInPlaceOf(areas)` (reads each area's top-left cell as the whole area until the answer is called);
  `ensureSpillsReaching` notes such a read for the whole area. Exposed on `OpenSheet`.
- `rangeReading.ts` `placesPastSheet`: `blankAt` tolerates tables that only note reads; `readInPlaceOf` in the
  reference's rows and columns.
- `subtotalRanges.ts` `rangesWithout`: a row's places inside the sheet are checked first, then its spans past the
  sheet are cut (`tailSpans`) and those of more than one place read in place while they are asked.

## Verification

- This branch against itself asking every place (`pastSheetOf` answering null, as before #943), and against main, over
  generated workbooks: array-form AGGREGATE spilling into its own
  reference over hidden and filtered rows, nested totals, errors, spills, self-reference, formulas reading the first
  place of a span, other sheets, defined names answering tables in a row: identical to asking every place; different from main only
  where main differs from asking every place. The harness goes red with the row's start not asked again and with the span read not widened. The depth
  condition is a guard only: the stand-in is set while blank places are checked, which calculate nothing, and removing
  it turns nothing red.
- Tests: the whole sheet below the formula answers at once as the same cells laid out (times out on main); loops found
  or not found as on main where the table spills into a checked place past the sheet.
