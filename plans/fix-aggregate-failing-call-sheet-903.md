# fix: an aggregate reads a failing call naming only known sheets in its place (#903)

## Finding

#894 reads a failing table call as the error it fails with, in its place among an aggregate's arguments, so an
earlier argument's error answers first, as the LET-bound form does. It left three kinds failing the whole aggregate:

| formula                               | main      | LET form |
| ------------------------------------- | --------- | -------- |
| `=SUM(NA(),FILTER(Sheet2!A1:A2,1/0))` | `#DIV/0!` | `#N/A`   |
| `=SUM(NA(),SORT(INDIRECT("ZZ!A1")))`  | `#REF!`   | `#N/A`   |
| `=COUNT(1,SORT(1/0))`                 | `#DIV/0!` | 1        |

## Decisions (Codex consult, recorded on the PR)

- Row 1 is a defect: Sheet2 exists, so nothing in the formula can fail on a missing sheet.
- Row 2 stays `#REF!`: in this engine a missing sheet, however reached, fails the formula whole, ahead of an earlier
  error and before a later draw (#112, `missingSheetPrecedence.ts`, `test_drawnDecisionHeld`):
  `=SUM(NA(),INDIRECT("ZZ!A1"))` and `=SUM(NA(),SORT(Nope!A1))` are `#REF!`. The LET form's `#N/A` is the outlier.
  Excel would answer `#N/A`; adopting that is a separate engine-wide decision.
- Row 3: COUNT reads the failure in place, as Excel's COUNT passes over an error argument and as
  `=COUNT(1,1/0)` already is. That part reverts on its own, so it is a separate PR.

## Fix

`calledCellsOrFailure` (functions/statistical.ts) keeps #894's sheet test only in a cell whose formula may name a
missing sheet: one that holds no drawn decision (`mayHoldDecisions()`, heldDecisionVeto.ts — its formula, names
written in, mentions a sheet the workbook lacks, a span of sheets, `INDIRECT`, a `#REF!` literal or a bracket). The
test is on the cell's written formula because the argument reaches the aggregate rewritten (`@XX!A1:A2` as `#VALUE!`,
`INDIRECT("Sheet2!A1")` as `Sheet2!A1`). A `#REF!` failure still fails the whole call everywhere, as on main; no thrown
`#REF!` was found in a formula naming only known sheets.

## Verification

- `tests/engine/test_aggregateFailedCallOrder.ts`: the generated matrix gains sheet-naming bases and calls, each
  against its LET form; row 1 and its variants read in place; row 2, a formula naming a missing sheet beside the call,
  and `@XX!` keep failing whole. Removing the cell test or the sheet test each turns a test red.
- A differential run of main against this branch over generated aggregate formulas (an argument beside × failing calls
  over known, missing and INDIRECT sheets × a missing-sheet tail): every changed answer is its LET form's, and none
  names a missing sheet or INDIRECT.
