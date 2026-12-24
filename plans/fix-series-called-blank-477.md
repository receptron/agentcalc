# fix: series readers and LINEST read a blank cell of a call's table as blank (#477)

## Problem

`seriesArg` (time-series.ts, behind AUTOCORREL, EMA, DECOMPOSE, DIFF, LOWESS, OUTLIERS and the other series
functions) and LINEST's `gridRead` (behind LINEST, LOGEST, TREND, GROWTH) read a call's table through
`getRangeGrid`, which gives a blank element as 0. A reference's blank cell is `#VALUE!` in both, so
`=AUTOCORREL(TAKE(S!A1:A3,3),1)` answered a number where `=AUTOCORREL(S!A1:A3,1)` is `#VALUE!`.

## Change

- `cellGridOf` in table-args.ts: an argument's cells as a reference's, a call's blank elements as the "" a
  reference's blank cell reads as. It is database.ts's `gridOf`, moved verbatim so the three readers share it.
- `seriesArg` and `gridRead` read through it.

## Scope

Readers that refuse a blank cell. Readers that skip one (MANNKENDALL.TEST, ARIMA, FORECAST.ETS, CORREL, SLOPE,
REGRESSION.SCORE) read a called slice's blank as 0 where a reference's is skipped; that is a different rule and
is filed separately.

## Tests

tests/engine/test_calledBlankSeries.ts: for each reader and each blank position (and none), TAKE/DROP slices
answer as the reference itself; reverting either reader turns it red.
