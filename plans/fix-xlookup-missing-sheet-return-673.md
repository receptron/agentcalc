# fix: an aggregate over XLOOKUP keeps #REF! for a return array on a missing sheet (#673)

## Finding

An aggregate reading XLOOKUP whole asks `xlookupChosenArgument` which argument the call answers with. The picker takes
the return array's bounds from the reference it names (`referenceNamedBy`), so a choice, a `LET` or an `INDIRECT`
naming `Missing!B1` gives bounds although the workbook has no sheet `Missing`. On a miss it then answers the
`if_not_found` argument, where XLOOKUP alone answers `#REF!` for that return array.

## Fix

The picker leaves the call to its own evaluation (null) when the return array's reference, as named, writes a sheet
the workbook does not have (`writesMissingSheet`, the check the lookup array already uses). A return array on a sheet
the workbook has picks as before.

## Verification

- `tests/engine/test_xlookupMissingSheetReturn.ts`: every return-array wrapper (bare, bracketed, IF, CHOOSE, LET,
  INDIRECT, IFERROR) × sheet name (present or missing, any case, quoted) × lookup array × hit or miss, under SUM,
  MAX and COUNT, answers what the call alone answers; the issue's rows are pinned. It fails on main.
