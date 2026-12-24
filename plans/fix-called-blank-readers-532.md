# fix: every function reads a TAKE/DROP reference slice as its range (#532, #540)

## Problem

Readers that skip or pair out a blank cell (SLOPE, CORREL, COVARIANCE, REGRESSION.SCORE, MANNKENDALL.TEST, ARIMA,
FORECAST.ETS and many more) and readers that keep a blank as blank (FFT, FILLNA, CUMCOUNT) read a `TAKE` / `DROP`
slice that ISREF calls a reference as the values it answers, a blank cell as 0. docs/functions.md says these calls
answer a reference that a function reads as one written out. #477 fixed the series readers and LINEST one by one.

## Change

`argumentsAsReferences` and `referencedOperands` (answeredReferences.ts) already hand a function an INDEX, XLOOKUP,
OFFSET or INDIRECT argument as the reference it answers. A TAKE or DROP slice now joins them, under a rule stated as
what is permitted (`slicesWrittenRange`, ownCellReach.ts, pure, read from the text alone):

- the slice cuts from a range written out (no name, calculation, nested slice or union);
- that range does not hold the formula's own cell, whose loop error stays;
- no count slices again, so a count is calculated once however counts nest;
- the function reads that place eagerly (`readsArgumentWhenNeeded`), so an XLOOKUP if_not_found or FILTER if_empty
  slice is left until it is needed;
- it is no member of a bracketed list (a union), whose areas are told apart before its operands are read (#574).

Everything else is read as main reads it. A slice whose count draws, or that ISREF does not call a reference, is
also read as before, since `alikeReferenceOf` refuses it.

A slice handed over reads only the cells it keeps, as the reference written out does: a formula in a cell it
discards is not calculated for it, so a loop through such a cell is no loop (`=TAKE(B1:D1,,1)+1` with D1 `=A1` reads
as `=B1+1`). SUM already read a slice so on main.

## Scope

The per-reader steps #477 and #410 added (seriesArg, LINEST's gridRead, the concentration functions) are left in
place: they also resolve choices, and removing them is a separate behaviour-preserving change.

## Verification

A census over every registered function (volatile ones left out) in several argument templates, comparing the range
with a TAKE/DROP slice of it at each blank position: before the change many differ, after it none do.

## Tests

tests/engine/test_calledBlankReaders.ts: readers from both issues and the census, each slice form and blank position,
answer as the range; a drawn slice is read as its values. Reverting the change turns it red.
