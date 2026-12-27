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
(`calledCellsOrFailure`, through `failureAsValue`), as a calculation written as a value already is. COUNT then passes
over it and COUNTA counts it, as for the LET form.

TREND's new_x, read through the same collection, keeps failing with the call's own error (`ArgumentValue.failed`):
it reads a written error as `#VALUE!` and a failed read as that failure.

A call naming a sheet the workbook lacks keeps failing the whole call, as on main (`SUM(NA(),SORT(Nope!A1))` and
`COUNT(1,FILTER(A1:A2,Nope!A1))` stay `#REF!`). A reference or a choice is read as before.

## Verification

- `tests/engine/test_aggregateFailedCallOrder.ts`: the issue's rows, and a generated set of aggregates × an argument
  beside (errors, numbers, ranges, text) × failing table calls over drawing and drawless bases × both orders, each
  against its LET-bound form with the same draws. Red on main.
- A differential run of main against this branch over generated aggregate formulas (an argument beside × one call)
  changes only formulas holding a failing table call, each now answering as its LET form; none of the sampled formulas
  naming a missing sheet changes. With two calls, a missing sheet after a failure is now reached and answers `#REF!`
  (`COUNT(SORT(1/0),SORT(Nope!A1))`, pinned).
- Reading on past a failure reaches later arguments main never read; a drawing table call chosen by IFERROR there is
  drawn twice, as it is alone on main (#896, separate).
