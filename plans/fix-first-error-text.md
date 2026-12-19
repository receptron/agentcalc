# fix: text that spells an error code is read as that error by the weighted statistics (#114)

## Problem

`firstError` in `src/engine/functions/sheets-statistics-math.ts` reads cells with `errorCodeOf`, which also takes
a plain string such as `#REF!` as that error. To the rest of the engine such a cell is text: `ISTEXT` is TRUE,
`ISERROR` FALSE, and `SUM` skips it. So `=AVERAGE.WEIGHTED(A1:A3,B1:B3)` with A2 holding the text `#REF!` answered
`#REF!`.

## Scope

`firstError`'s callers:

- `weightedPairs`, through `pairsAt`: AVERAGE.WEIGHTED, MEDIAN.WEIGHTED, PERCENTILE.WEIGHTED and STDEV.WEIGHTED;
- META.ANALYSIS (`meta-analysis-math.ts`, `meta-analysis.ts`).

The other readers of `errorCodeOf` or `isSpreadsheetError` parse a reference written as an argument (`#REF!` in place
of a range), not a cell value, and keep reading the spelling.

## Fix

`firstError` returns the first cell that is an error value (`isSpreadsheetErrorValue`).

## Verification

`tests/engine/test_errorSpellingText.ts` checks that, for each of those functions, each error code spelled as text in
a value or a weight gives the same answer as other text, and that a real error value still answers its error. It
fails on `main`.

Two existing tests used the text `#N/A` / `#DIV/0!` as a stand-in for an error cell (`test_sheetsStatistics.ts`,
`test_metaAnalysis.ts`). They now use real error values (`NA_ERROR`, `=NA()`, `=1/0`), and the weightedPairs test
also checks that the text is left out.

## Out of scope

A typed `#REF!` is the error itself when a formula refers to the cell directly (`=A2+1` answers `#REF!`, through
`cellErrorCode`), as Excel stores it. Every range reader treats it as text (`SUM`, `AVERAGE`, `COUNT`, `MAX`,
`SUMPRODUCT`, `CORREL`, `ISTEXT`, `ISERROR`). This PR makes the weighted statistics agree with the range readers. It
does not settle that split.
