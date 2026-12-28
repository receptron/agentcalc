# fix: an aggregate reads a failing call in its place among its arguments (#817)

## Finding

`=SUM(NA(),TRIMRANGE(RAND()/0))` answered `#DIV/0!`; the LET-bound form answers `#N/A`. The aggregates read a call
that may answer a table (`answersTable`) through a range reader (`argumentValues`, functions/statistical.ts). When the
call's calculation fails, the reader throws, and the throw ends the aggregate's reading before it answers an earlier
argument's error. A drawing reference call reaches that reader because it is not resolved ahead; a drawless one
failing the same way does too: `SUM(NA(),SORT(1/0))`, `SUM(NA(),INDEX(1/0,1))`, `SUM(NA(),FILTER(A1:A2,1/0))` and
`COUNT(1,SORT(1/0))` answered `#DIV/0!`.

## Fix

`argumentValues` reads such a call's failure as the error it fails with, written in the call's place
(`calledCellsOrFailure`), as a calculation written as a value already is. COUNTA counts it, as for the LET form.

What is read so is stated as what is permitted, and everything else keeps failing the whole call as on main:

- the aggregate is not COUNT. COUNT passes over a written error, so no earlier error answers ahead of the failure, and
  main's pinned answer (`COUNT(XLOOKUP(1,SEQUENCE(-1),S!B1,9))` is `#VALUE!`, #557) stays;
- the call names no sheet: no `!` outside its texts. A missing sheet has more spellings than a check can list
  (`XX:Sheet2!A1`, `@XX!A1:A2`), and its failure must stop the formula before a later draw;
- the failure is not `#REF!`, which a missing sheet named inside a text (`INDIRECT("XX!A1")`) fails with.

TREND's new_x, read through the same collection, keeps failing with the call's own error (`ArgumentValue.failed`):
it reads a written error as `#VALUE!` and a failed read as that failure.

A reference or a choice is read as before. A sheet-naming call and a `#REF!` failure are left as on main (#903).

## Verification

- `tests/engine/test_aggregateFailedCallOrder.ts`: the issue's rows, and a generated set of aggregates × an argument
  beside (errors, numbers, ranges, text) × failing table calls over drawing and drawless bases × both orders, each
  against its LET-bound form with the same draws. Red on main.
- A differential run of main against this branch over generated aggregate formulas (an argument beside × one call)
  changes only formulas holding a failing table call, each now answering as its LET form; none of the sampled formulas
  naming a sheet changes.
- `test_drawnDecisionHeld`, `test_xlookupPickedError` and `test_xlookupMissingSheetReturn` stay green; each of the three
  permitted-form conditions, removed, turns a test red.
- Reading on past a failure reaches later arguments main never read; a drawing table call chosen by IFERROR there is
  drawn twice, as it is alone on main (#896, separate).
