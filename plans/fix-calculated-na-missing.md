# Fix: a calculated #N/A in FILLNA, DROPNA and IMPUTE's table is a missing value (#66)

## Problem

FILLNA, DROPNA and IMPUTE read `#N/A` as a missing value, but only when it arrives as a cell: `=FILLNA(NA(),0)` is
`0`, while `=FILLNA(NA()+1,0)` is `#N/A`. A table argument that is one calculated value is read through the
evaluator's throwing read, so its `#N/A` ended the function before the missing-value rule saw it.

## Change

- `src/engine/functions/naFailureAsMissing.ts`: `naFailureAsMissing(read)` answers `read()`'s table, except that a
  `FormulaError` displaying `#N/A` becomes one `#N/A` cell, as a written `NA()` is read. Any other failure is
  rethrown, so `1/0` and a missing sheet's `#REF!` stay the answer.
- FILLNA (through `lineWithMissingArg` in `series-fill.ts`), DROPNA and IMPUTE read their table through it.
- The shared readers (`cellGrid`, `cellLineArg`) are unchanged: every other function keeps a calculated `#N/A` as
  its answer.
- INTERPOLATE also reads `#N/A` as missing, but its answer is the same either way (a lone missing point
  interpolates to `#N/A`), so it is left as it is.

## Tests

`tests/engine/test_naFailureAsMissing.ts`: the helper in both directions, and for each of FILLNA (a value, ffill),
INTERPOLATE, DROPNA (any, all) and IMPUTE, every calculated `#N/A` from a list of expressions answers as `NA()` does,
while `1/0` and a missing sheet stay the answer.
