# fix: COUNT passes over a failing call as over an error written in its place (#903)

## Finding

`=COUNT(1,SORT(1/0))` answered `#DIV/0!`; its LET-bound form `=LET(b,SORT(1/0),COUNT(1,b))` answers 1, as
`=COUNT(1,1/0)` and `=COUNT(SEQUENCE(-1))` already do. #894 reads a failing table call as the error it fails with,
in its place among an aggregate's arguments, but kept COUNT failing the whole call (`READS_FAILURE_WHOLE`), because
`test_xlookupPickedError` (#557) listed `COUNT(%s)` among the readers asserted to answer XLOOKUP's own error.

## Decision (Codex consult, recorded on the PR)

COUNT reads the failure in place like every other aggregate. Excel's COUNT does not count an error argument and never
answers one for it, written or calculated. #557's point stands: a lookup array that fails to calculate is no search, so
XLOOKUP answers its error rather than the if_not_found. COUNT of that error is COUNT of the error written alone (0);
the fallback would have counted 1, so the test still catches #557's defect.

## Fix

`calledCellsOrFailure` (functions/statistical.ts) no longer excludes COUNT. Built on #947, which reads a call naming
only known sheets in place, so `=COUNT(1,FILTER(Sheet2!A1:A2,1/0))` is 1 too.

## Verification

- `tests/engine/test_aggregateFailedCallOrder.ts`: COUNT joins the generated matrix against the LET form; the issue's
  row is 1, a later draw is drawn once, and failing calls count as their written errors do.
- `tests/engine/test_xlookupPickedError.ts`: COUNT answers what COUNT of the call's error written alone answers (0),
  where the if_not_found fallback would count 1. A thrown `#REF!` (`XLOOKUP(1,INDEX(S!D1,2),S!B1,9)`) still fails COUNT
  whole, as it fails every aggregate: a missing sheet read through another cell fails so.
- The missing-sheet COUNT cases (`=COUNT(NA(),Nope!A1)`, `=COUNT(1,FILTER(A1:A2,Nope!A1))`) stay `#REF!`.
