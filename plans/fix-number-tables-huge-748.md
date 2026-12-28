# Fix: ANOVA2, VECTOR.AUTOREG, JOHANSEN.TEST, COINT.TEST and CLUSTER.SCORE on a reference too large to lay out (part of #748)

## Problem

`ANOVA2`, `VECTOR.AUTOREG`, `JOHANSEN.TEST`, `COINT.TEST`'s x and `CLUSTER.SCORE` (data and labels) laid every table out,
so a huge, mostly blank one such as `S!A1:XFD262144` answered #ERROR!.

## Approach

- The table is read through `cellGridUnlessOversized`, so a reference too large to lay out is kept as its stored cells.
- A table of numbers refuses a blank, so a stored one answers its first error cell in reading order, else #VALUE! for
  its blank places, else #NUM!, the cap's answer (`storedNumberTableRefusal`, cellBlock.ts). `VECTOR.AUTOREG` leaves
  its header row out of the body first (`blockWithout`), as it slices it off a laid-out table.
- `CLUSTER.SCORE` reads its data through `blockKeptCompleteRows` (cellBlock.ts), which keeps a stored table's complete
  rows without the layout cap: a score is computed over the paired rows only, and `silhouette_samples` answers one
  cell per row, which a single column always fits; its labels are read as stored cells
  (`labelledCompleteRows`): the data's first error, then the labels', then #N/A for labels of another length; labels are
  read at the kept rows only. `labelledRows` keeps its signature for laid-out tables.

## Tests

`tests/engine/test_numberTablesOversized.ts`: #VALUE! for an empty huge reference; the first error cell before the
blanks and the text; VECTOR.AUTOREG's header row left out; the settings read in the laid-out order; CLUSTER.SCORE's
data error, labels' error and #N/A; no complete row (#CALC!); complete rows of a huge table scored as the same rows
laid out, with the labels' #N/A, #CALC! and first error.
