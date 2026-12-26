# Fix: the survival readers on a reference too large to lay out (part of #748)

## Problem

`KAPLANMEIER`, `NELSONAALEN`, `LOGRANK.TEST`, `RMST`, `CUMINC`, `GRAY.TEST`, `COXPH` and `COXPH.PREDICT` read each
column through `cellGrid(...).flat()` and the covariates through `cellGrid`, so a huge, mostly blank reference such as
`S!A1:XFD262144` was laid out first and answered #ERROR!.

## Fix

- `columnArg` (survival.ts) keeps a reference too large to lay out as its stored cells (`oversizedCells`), its first
  place (and its empty text) dropped under a header (`cellsPast`, sparseCells.ts). Anything else is read as before.
- `filledRows` and `firstError` (survival-subjects.ts) take a column laid out or stored (`SubjectColumn`). A row is
  filled only where every column holds a cell, and a stored column holds none off its kept places, so the rows are
  read only at the places of the stored column keeping fewest, which bounds the rows read by the cells stored. Each
  set of columns checked together keeps its checks and their order: lengths, then error cells.
- `coxSubjects` takes the covariates as a `CellBlock`: a stored block is split into stored columns, and a subject
  that fills its full width is #NUM!, the layout cap, as `blockCompleteRows` answers for kept rows of such a block.
  `COXPH`'s names and its header's y name are read without laying the reference out.
- `SURVREG` already answered a reference too large to lay out, and keeps its own rule.

## Left out

The other families of #748 follow in their own PRs. Expressions over such a reference are #450; one-value slots
are #736.

## Unchanged on ordinary inputs

A column that is not too large to lay out reaches `filledRows` as an array, whose rows are read at every place as
before. An old-against-new run of generated survival formulas (every reader above, `SURVREG` too) on generated sheets
gave identical answers.

## Tests

`tests/engine/test_survivalOversized.ts`: #N/A beside a column of another length; blank stored columns; generated
stored columns, each sheet with its own rows and row lengths, against the same cells laid out, with and without a
header, each formula required to answer more than an error at least once; grouped `CUMINC` with a blank place before
an overlapping subject; the first error cell past a header's; `COXPH`'s stored covariates without a full row, with one
(#NUM!), with one beside a blank duration or stratum, and with an error cell on another row; a covariate column filled
down a tall reference. `cellsPast` and its empty text against the cells laid out in `test_sparseCells.ts`.
