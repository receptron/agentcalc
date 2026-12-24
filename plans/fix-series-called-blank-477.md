# fix: series readers and LINEST read a TAKE/DROP reference slice as its range (#477)

## Problem

`seriesArg` (time-series.ts, behind AUTOCORREL, EMA, DECOMPOSE, DIFF, LOWESS, OUTLIERS and the other series
functions) and LINEST's `gridRead` (behind LINEST, LOGEST, TREND, GROWTH and every reader of `gridArg`: OLS, WLS,
GLM and the regressions built on them) read a call through `getRangeGrid`, which answers a slice's values with a
blank as 0. docs/functions.md says TAKE and DROP answer a reference that a function reads as one written out, and
a reference's blank cell is `#VALUE!` in these readers.

## Change

Both readers first write a slice that ISREF calls a reference as the range it names, through
`alikeReferenceOf` (chosenArgument.ts), the step HHI and the other concentration functions already take (#410).
A slice whose count is drawn anew (RANDBETWEEN), or that ISREF does not call a reference, is read as before.

## Scope

Readers that skip a blank cell (MANNKENDALL.TEST, ARIMA, FORECAST.ETS, CORREL, SLOPE, REGRESSION.SCORE) read a
reference slice's blank as 0 where the range's is skipped: #532.

## Tests

tests/engine/test_calledBlankSeries.ts: for each reader and each blank position (and none), TAKE/DROP slices
answer as the range itself; a drawn slice answers as its values. Reverting either reader turns it red.
