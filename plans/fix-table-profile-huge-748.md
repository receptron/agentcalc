# Fix: VALUECOUNTS, DESCRIBE, CORRMATRIX, COVMATRIX and IMPUTE on a reference too large to lay out (part of #748)

## Problem

`VALUECOUNTS`, `DESCRIBE`, `CORRMATRIX`, `COVMATRIX` and `IMPUTE` laid every table out, so a huge, mostly blank one such as
`S!A1:XFD262144` answered #ERROR!.

## Approach

- `VALUECOUNTS` counts the stored values of such a reference; it leaves blanks out, so the counts are unchanged.
- `columnsArg` (table-profile.ts) reads the table through `cellGridUnlessOversized`. A stored table is split into its
  columns' stored cells (`storedColumns`, moved from cox-subjects.ts to cellBlock.ts so both readers share it). With a
  header, each column's first place is its header and the rest its body (`cellsPast`).
- `DESCRIBE` reads only a column's filled cells, in order, so a stored column's kept cells stand for it
  (`keptCellsOf`). The first error is still found column by column, the body before the headers.
- `CORRMATRIX` and `COVMATRIX` pair two columns only at the rows both fill: a stored column is paired at its kept places
  (`keptPairs`). A stored table whose matrix could not be laid out (a row and a column per column, plus one each for headers) answers #NUM!, the
  cap's answer, after the method, the flags and the first error cell. A laid-out table keeps its rules.
- `IMPUTE` answers the whole table, which could not be laid out. A stored table answers, in the laid-out order, its
  settings' refusal, its body's first error that is not missing (#N/A and blanks are), a method's refusal of a
  column's known values (`storedImputeRefusal`), else #NUM!. The header row is left out of the body as before.

## Tests

`tests/engine/test_tableProfileOversized.ts`: an empty huge reference; #NUM! for a matrix too large to lay out, after the
method, the flags and the first error cell; generated stored cells against the same cells laid out, for the full-width
reference (counts and summaries) and for a narrow one too large to lay out whose matrix fits (matrices, summaries,
headers); the first error cell column by column, the body before the headers; IMPUTE's refusals in order, then #NUM!.
