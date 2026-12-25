# Fix: the table readers on a reference too large to lay out (part of #722)

## Problem

The count tables (`countTable` in countTables.ts: FISHER.TEST, MCNEMAR.TEST, CHISQ.CONTINGENCY, CRAMERS.V,
COCHRANQ.TEST, TREND.TEST, MANTELHAENSZEL.TEST, ODDSRATIO, BARNARD.TEST, BOSCHLOO.TEST and their kin), TREND.TEST's
scores, PROPORTIONS.ZTEST's counts and the reliability readers (CRONBACH.ALPHA, ICC, FLEISS.KAPPA,
KRIPPENDORFF.ALPHA, KENDALL.W) read their table with `cellGrid`, which lays a huge, mostly blank reference such as
`S!A1:XFD262144` out, so each answered #ERROR!.

## Fix

Each reads through `cellGridUnlessOversized`, as #608 and #648 did for the series readers, and keeps its checks in the
same order: the first error cell, then the refusal the shape implies, then the cells'.

- `countTable`: the first error cell (`blockFirstError`), then the shape. A rule's `fits` now reads the table's
  `BlockShape` (height, width, whether every row is that wide), which answers as the grid did for every laid-out
  table. A table too large to lay out then answers #VALUE! for a blank place or a cell that is not a number, as a
  laid-out one does, and #NUM! (the layout cap) for numbers in every place. `anyShape` moved into countTables.ts.
- TREND.TEST's scores and PROPORTIONS.ZTEST's counts: the first error cell, then #VALUE! or #N/A as their count
  implies; no table has that many columns, and no sample count is that long.
- The reliability readers take a `CellBlock`. `numberRows` and `countRows` read complete rows through
  `blockCompleteRows`. `unitRatings` keeps a stored unit's ratings only. A unit's blank places add nothing to an
  agreement, so KRIPPENDORFF.ALPHA answers as the same cells inside the sheet do; its two-rater check reads the
  reference's width. A complete row in a table too large to lay out is #NUM! for the readers that keep complete rows
  (CRONBACH.ALPHA, ICC, FLEISS.KAPPA, KENDALL.W), as in `blockCompleteRows`; KRIPPENDORFF.ALPHA reads units and has
  no such cap.

## Left out

The cumulative readers of #722 follow in their own PR. The one-value slots are #736.

## Unchanged on ordinary inputs

A table that is not too large to lay out is read by the same `cellGrid` and reaches the same checks as on main. An
old-against-new run of generated table-reader formulas on generated sheets gave identical answers.

## Tests

`tests/engine/test_tableReadersOversized.ts`: each reader's answer on an empty huge reference; KRIPPENDORFF.ALPHA of a
huge reference against the same cells inside the sheet; #NUM! for a complete row; #VALUE! for text and for blank
places; the first error cell before the shape.
