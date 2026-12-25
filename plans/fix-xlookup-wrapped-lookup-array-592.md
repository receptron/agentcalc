# fix: an aggregate over XLOOKUP searches a wrapped lookup array as its reference (closes #592)

## Problem

An aggregate reading XLOOKUP whole (`SUM(XLOOKUP(…))`) asks XLOOKUP's picker (`xlookupChosenArgument`) for the cell it
finds. The picker searched the lookup array as written. A choice or brackets around a reference (`IF(TRUE,D1)`,
`(D1)`, `CHOOSE(1,D1)`, `IFERROR(1/0,D1)`) read through the range reader drop an error cell, so an approximate search
over `D1` holding `#N/A` found nothing and answered if_not_found, where the call alone, which reads the reference,
finds the error cell as the next larger value. A lookup array naming a missing sheet through a call
(`IF(TRUE,INDIRECT("Missing!A1"))`) answered if_not_found under the aggregate and #REF! alone. The cross-sheet split
the issue first listed (`#REF!` under SUM) no longer reproduces on main.

## Change

`xlookup.ts` `searchedLookupArray`: before the picker searches, the lookup array is read as the reference it names
(`referenceNamedBy`, brackets around it dropped), as the call alone reads it; one on a sheet the workbook does not have
makes the picker pick nothing, so the whole call is calculated and answers its #REF!. Anything else is searched as
written, as before.

## Left out

- A catcher around one blank cell (`IFNA(A4,0)`, `IFERROR(A4,0)`) is still read as its value by the picker: #667.

## Verification

- `tests/engine/test_xlookupPickedLookupArray.ts`: a grid of lookup values, wrapped lookup arrays (same sheet and
  qualified, a range and one error cell) and match/search modes, each alone against under SUM; the error cell under an
  approximate match; the missing-sheet cases. All three red on main's source.
