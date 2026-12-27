# fix: a calculation at a range place naming an existing sheet reads as it does on its own sheet (#612)

## Finding

The range readers resolve the text they are handed through `resolveSheetData` (calculator.ts), which split any text at
its first `!`. A calculation such as `IF(TRUE,1,S!A1)` split into a "sheet" `IF(TRUE,1,S` the workbook does not have, so
the read failed with `#REF!`, where the same calculation naming its own sheet's cell (`IF(TRUE,1,B1)`) reads as no cells.
The drawing form was never settled where read (`settlesWhereRead` kept every text naming a sheet on the readers' path),
so `=COUNTIF(IF(TRUE,1/0,S!A1+RAND()),1)` was `#REF!` too.

## Fix

- `readSheetQualifier.ts` (pure): a sheet-qualified reference or union keeps its qualifier; a calculation naming only
  sheets the workbook has (`namesOnlyKnownSheets`: no 3-D span, every `!` an error literal or a known sheet's) is read on
  the formula's own sheet when calculating it again changes nothing (no draw, clock, callback or chart, injected as
  `calculatesAlikeAgain`), so it is not calculated an extra time there. Only a calculation naming sheets plainly
  (`namesSheetsPlainly`: no qualified call such as `'S'!RAND()`, spaced qualifier, sheet-to-sheet range, 3-D span or
  union) and holding no error literal ending in `!` (which a rewrite writes for `S!A1:T!A2`) is read so. `resolveSheetData` uses it.
- `argumentReadAhead.ts` / `rangeErrorReads.ts`: a drawing range argument is kept on the readers' path only where it names
  a sheet the workbook may not have or names one other than plainly (`namesUnknownSheet` = not `namesSheetsPlainly`), so one naming existing sheets is settled as
  one naming none.
- Moved pins: an XLOOKUP return array `S!A1+RAND()` / `S!A1+IFERROR(A1:RAND(),5)` on sheet S now calculates as the same
  array naming `A1` plainly does, rather than answering `#N/A` with one draw fewer.

## Checked

- Generated readers (criteria, lookups, COUNTBLANK, ROWS, COUNTA, SUM, INDEX, TRIMRANGE, …) over calculations, choices,
  reference calls, LETs and unions naming S, a quoted S, a range on S, the own sheet by name, and a missing sheet, old
  against new: every changed answer equals the same formula naming the own sheet's cells; nothing naming the missing
  sheet changed.
- Left as before: a union or range chain across sheets, and a calculation naming a missing sheet (`#REF!`).
