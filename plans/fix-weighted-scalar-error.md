# fix: a weighted statistic's argument that answers one error answers that error (#113)

## Problem

`weightedTable` (sheets-statistics.ts) reads a call through `tableArg`, which stands a call's scalar answer as a one-cell
table. When that answer is an error (`SEQUENCE(NA())`, `SEQUENCE(0)`, `FILTER` with no match), the table is one error
cell, and the caller's shape check against the other argument answers `#VALUE!` instead of the error.
`AVERAGE.WEIGHTED`, `MEDIAN.WEIGHTED`, `PERCENTILE.WEIGHTED`, `STDEV.WEIGHTED` and `META.ANALYSIS` (effects and variances)
all read through it. META.ANALYSIS's labels go through `cellGrid`, which does the same for `NA()` and for a call.

Reproduced on main: `=AVERAGE.WEIGHTED(SEQUENCE(NA()),B1:B2)` and `=META.ANALYSIS(A1:A3,B1:B3,"dl",NA())` answer `#VALUE!`.

## Fix

- `soleErrorOf(table)` (soleError.ts, already used by the stacking functions) returns the table's only cell when it
  is an error.
- `weightedTable` returns it for a call. A reference still reads its cells: a one-cell range holding an error goes to
  the shape check and then the first-error rule, as before.
- META.ANALYSIS reads labels through `cellGridOrError`: `cellGrid`, except that an argument other than a reference that
  answers one error answers that error.

- `pairsAt` keeps the first error first, as META.ANALYSIS does:
  - a direct reference to a sheet the workbook lacks, in the values or the weights, is the whole formula's `#REF!`,
    checked before either is read;
  - the values and the weights are read through `failureAsValue`, so a calculation that throws (`UNIQUE(1/0)`) is
    an error value in its place: an error cell already in the values answers before a weights failure, and an
    earlier pair's error before a later pair's;
  - AVERAGE.WEIGHTED, PERCENTILE.WEIGHTED and STDEV.WEIGHTED check every argument (every pair, and k or
    ddof) for a missing sheet before reading any.

So the first error is the answer, as it already is for CORREL, COVARIANCE.S and FORECAST.LINEAR. A value written
directly that fails (`NA()`) beside a missing sheet now answers `#REF!` too, where it answered its own error.

## Scope

- A call answering a one-cell array that holds an error (`MAKEARRAY(1,1,LAMBDA(r,c,NA()))`) now answers that error
  too, instead of the shape check's `#VALUE!`. The engine reads it the same way as a scalar error.
- Left out: other readers that stand a scalar error as a one-cell table before a shape check, for example
  `SUMPRODUCT(SEQUENCE(NA()),B1:B2)`. They are a separate decision.

## Verification

- `tests/engine/test_weightedScalarError.ts` covers each failing call (`SEQUENCE(0)`, `SEQUENCE(NA())`,
  `SEQUENCE(1/0)`, an empty `FILTER`, `INDEX(…,NA())`, `LET`) in the values and the weights of the four weighted
  statistics (both positions for each), and in META.ANALYSIS's effects, variances and labels. A table that is not one error keeps the shape
  check. The test fails on main.
