# Fix: a calculated #N/A in FILLNA, INTERPOLATE, DROPNA and IMPUTE's table is a missing value (#66)

## Problem

FILLNA, INTERPOLATE, DROPNA and IMPUTE read `#N/A` as a missing value, but only when it arrives as a cell: `=FILLNA(NA(),0)` is
`0`, while `=FILLNA(NA()+1,0)` is `#N/A`. A table argument that is one calculated value is read through the
evaluator's throwing read, so its `#N/A` ended the function before the missing-value rule saw it.

## Change

- `src/engine/functions/naFailureAsMissing.ts`: `naFailureAsMissing(read)` answers `read()`'s table, except that a
  `FormulaError` displaying `#N/A` becomes one `#N/A` cell, as a written `NA()` is read. Any other failure is
  rethrown, so `1/0` and a missing sheet's `#REF!` stay the answer.
- FILLNA and INTERPOLATE (through `lineWithMissingArg` in `series-fill.ts`), DROPNA and IMPUTE read their table
  through it.
- The shared readers (`cellGrid`, `cellLineArg`) are unchanged: every other function keeps a calculation failing with `#N/A` as
  its answer.
- Other functions that recognize missing points in a series (the ARIMA family, the exponential smoothing functions,
  EWM, RANKS), each by its own rule, also answer a calculated `#N/A` before reading their other arguments; they are tracked separately.

## Tests

`tests/engine/test_naFailureAsMissing.ts`: the helper in both directions, and for each of FILLNA (a value, ffill),
INTERPOLATE, DROPNA (any, all) and IMPUTE, every calculated `#N/A` from a list of expressions answers as `NA()` does,
also with a later argument that is an error, while `1/0` and a missing sheet stay the answer.
