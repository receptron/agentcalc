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

`calledCellsOrFailure` (functions/statistical.ts) keeps #894's sheet test (no `!` outside the call's texts) only in a
cell whose formula may name a missing sheet: one that holds no drawn decision (`mayHoldDecisions()`, heldDecisionVeto.ts
— its formula, names written in, mentions a sheet the workbook lacks, a span of sheets, `INDIRECT`, a `#REF!` literal or
a bracket). There #894's reading is unchanged. In every other cell a failing call is read in place, a `#REF!` failure
aside, as on main; that includes a call whose only `!` ends an error, written (`FILTER(A1:A2,1/0,#VALUE!)`) or resolved
(`@A1:A2` arrives as `#VALUE!`), which #894's text test caught though it names no sheet. Each such answer is its LET
form's.

The test is on the cell's written formula because the argument reaches the aggregate rewritten (`@XX!A1:A2` as
`#VALUE!`, `INDIRECT("Sheet2!A1")` as `Sheet2!A1`). A `#REF!` failure still reaches such a cell from a cell it reads that names a missing
sheet (`SORT(A13+1)`, A13 holding `=ZZ!A1`), and keeps failing whole there, as on main.

## Left out (pre-existing, Codex round 1 notes)

- AVERAGEA and the other A-functions recount a returned one-cell error array (`emptyTextZeros`) and fail `#REF!` where
  the LET form answers the earlier error.
- MODE stops at a blank first argument before a later call draws, and binding a call by LET moves its draw first; the
  LET form is not the reference for draw order there.

## Verification

- `tests/engine/test_aggregateFailedCallOrder.ts`: the generated matrix gains sheet-naming bases and calls, each
  against its LET form; row 1 and its variants read in place; row 2, a formula naming a missing sheet beside the call,
  and `@XX!` keep failing whole; a call whose only `!` ends an error reads as its LET form; a
  `#REF!` read from a cell naming a missing sheet keeps failing whole. Removing the `#REF!` clause turns that case red. Removing the cell test or the sheet test each turns a test red.
- A differential run of main against this branch over generated aggregate formulas (an argument beside × failing calls
  over known, missing and INDIRECT sheets × a missing-sheet tail): every changed answer is its LET form's, and none
  names a missing sheet or INDIRECT.
