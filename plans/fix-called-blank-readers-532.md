# fix: every function reads a TAKE/DROP reference slice as its range (#532, #540)

## Problem

Readers that skip or pair out a blank cell (SLOPE, CORREL, COVARIANCE, REGRESSION.SCORE, MANNKENDALL.TEST, ARIMA,
FORECAST.ETS and many more) and readers that keep a blank as blank (FFT, FILLNA, CUMCOUNT) read a `TAKE` / `DROP`
slice that ISREF calls a reference as the values it answers, a blank cell as 0. docs/functions.md says these calls
answer a reference that a function reads as one written out. #477 fixed the series readers and LINEST one by one.

## Change

`argumentsAsReferences` (answeredReferences.ts) already hands every function an INDEX, XLOOKUP, OFFSET or INDIRECT
argument as the reference it answers, through `alikeReferenceOf`. TAKE and DROP join that list, so every function's
argument and every array operand is handed over as the range, in one place. A slice whose count draws anew, or that
ISREF does not call a reference, is read as before, since `alikeReferenceOf` refuses it.

Two cases keep main's reading:

- A slice cut from a range that holds the formula's own cell (`ownCellReach.ts`, pure, from the text alone). Its
  values are calculated from the whole range, so that loop's error stays; nothing is calculated to find this out, so
  a call that reads the reference without its cells (ISREF, ISFORMULA) reads no cell it did not read before.
- A slice that is a member of a bracketed list (a union), whose areas are told apart before its operands are read.
  The gap between that and the written union is #574.

## Scope

The per-reader steps #477 and #410 added (seriesArg, LINEST's gridRead, the concentration functions) are left in
place: they also resolve choices, and removing them is a separate behaviour-preserving change.

## Verification

A census over every registered function (volatile ones left out) in several argument templates, comparing the range
with a TAKE/DROP slice of it at each blank position: before the change many differ, after it none do.

## Tests

tests/engine/test_calledBlankReaders.ts: readers from both issues and the census, each slice form and blank position,
answer as the range; a drawn slice is read as its values. Reverting the change turns it red.
