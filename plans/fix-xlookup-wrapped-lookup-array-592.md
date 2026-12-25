# fix: an aggregate over XLOOKUP searches a wrapped lookup array as its reference (part of #592)

## Problem

An aggregate reading XLOOKUP whole (`SUM(XLOOKUP(…))`) asks XLOOKUP's picker (`xlookupChosenArgument`) for the cell it
finds. The picker searched the lookup array as written. A choice or brackets around a reference (`IF(TRUE,D1)`,
`(D1)`, `CHOOSE(1,D1)`, `IFERROR(1/0,D1)`) read through the range reader drop an error cell, so an approximate search
over `D1` holding `#N/A` found nothing and answered if_not_found, where the call alone, which reads the reference,
finds the error cell as the next larger value. A lookup array naming a missing sheet through a call
(`IF(TRUE,INDIRECT("Missing!A1"))`) answered if_not_found under the aggregate and #REF! alone. The cross-sheet split
the issue first listed (`#REF!` under SUM) no longer reproduces on main.

## Change

`xlookup.ts` `searchedLookupArray`: once the return array is a reference and the lookup value reads without error,
the lookup array is read as the reference it names (`referenceNamedBy`, brackets around it dropped), as the call alone
reads it. The choice is decided ahead only for a wrapper that writes a cell
(`writesCell`), no missing sheet (`writesMissingSheet`) and no INDIRECT call (`callsIndirect`). One writing a missing
sheet is left to the whole call before its choice is decided. Any other wrapper is searched as written, as before, so
no choice is decided ahead and then decided again. The lookup value is read once, kept for the search. Reading the return array and the lookup value first keeps the choice from being calculated where
the call alone never reaches it.

## Left out

- A catcher around one blank cell (`IFNA(A4,0)`, `IFERROR(A4,0)`) is still read as its value by the picker: #667.
- A return array on a missing sheet answers if_not_found under an aggregate and #REF! alone: #673.
- A wrapper calling INDIRECT is searched as written, as on main: one naming a missing sheet
  (`IF(TRUE,INDIRECT("Missing!A1"))`) still answers if_not_found under an aggregate, and a blank cell it names is read
  as 0; left on #592.
- A wrapper naming a defined name and no cell, and a choice deciding a scalar, are searched as written.

## Verification

- `tests/engine/test_xlookupPickedLookupArray.ts`: a grid of lookup values, wrapped lookup arrays (same sheet and
  qualified, a range and one error cell) and match/search modes, each alone against under SUM; the error cell under an
  approximate match; the missing-sheet cases; a wrapper also naming a missing sheet, under SUM, AVERAGE, MIN, MAX and
  PRODUCT; an INDIRECT left unread; the choice's SPARKLINE calls where the call alone reaches it or not.
- `tests/engine/test_missingSheetWritten.ts`: `writesMissingSheet`, `callsIndirect` and `writesCell` both ways.
- SPARKLINE in a choice searched as written runs as often under SUM as alone.
- A safe INDIRECT wrapper keeps the picked cell for COUNTA, COUNTBLANK, ROW and ISREF; SPARKLINE in the lookup value runs
  once, and in a choice beside a missing sheet not at all.
