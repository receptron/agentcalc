# Fix: the survival readers on a reference too large to lay out (part of #748)

## Problem

`KAPLANMEIER`, `NELSONAALEN`, `LOGRANK.TEST`, `RMST`, `CUMINC`, `GRAY.TEST`, `COXPH` and `COXPH.PREDICT` read each
column through `cellGrid(...).flat()` and the covariates through `cellGrid`, so a huge, mostly blank reference such as
`S!A1:XFD262144` was laid out first and answered #ERROR!.

## Fix

- `columnArg` (survival.ts) keeps a reference too large to lay out as its stored cells (`oversizedCells`), its first
  place dropped under a header (`cellsPast`, sparseCells.ts). Anything else is read as before.
- `filledRows` and `firstError` (survival-subjects.ts) take a column laid out or stored (`SubjectColumn`). A row is
  filled only where every column holds a cell, and a stored column holds none off its kept places, so the rows are
  read only at a stored column's places. Lengths still compare first (#N/A), then the first error cell in argument
  order.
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
stored columns against the same cells laid out, with and without a header; the first error cell past a header's;
`COXPH`'s stored covariates with and without a full row. `cellsPast` against the cells laid out in
`test_sparseCells.ts`.
