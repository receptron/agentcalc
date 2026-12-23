# fix: the class readers keep a reference past the sheet as its stored cells (#499)

## Goal

`classData` and `pointsOf` (class-data-math.ts) read their ranges through `cellGrid`, which lays out every place of a
reference, so a huge mostly blank block (`S!A1:XFD262144`) failed the dense read (`#ERROR!`) and a smaller one filled
millions of blank places before any check. They are shared by LDA, QDA, NAIVEBAYES, KNN, KNN.REGRESS, TREE,
TREE.PREDICT, MNLOGIT, MNLOGIT.PREDICT, ORDLOGIT, and COXPH.PREDICT's new_covariates.

## Changes

- cellBlock.ts: a block's shape, a cell reader, the kept cells in reading order, and the block without its first rows
  or columns, each for a laid-out and a sparse block.
- class-data-math.ts: `classData` and `pointsOf` take a `CellBlock`. Checks in the same order as before: the first
  error (y's, then x's), the shape (#REF!), then the observations. With a sparse block only the observations it keeps
  every cell of are looked at, so the blank places past the sheet are never laid out. `pointsOf` refuses a sparse
  new_x not keeping every place (#VALUE!, a blank cell) after the shape check. `blocksWithoutHeader` is
  `withoutHeader` for blocks.
- The callers read through `cellBlock`; ORDLOGIT's order list through `blockKeptCells`.
- tests/engine/test_classDataBlocks.ts: the huge blocks answer at once; whole columns answer as the bounded data; and
  the property that a block kept as its stored cells reads as the same block laid out, over generated grids.

## Verification

The old `classData`, `pointsOf` and `withoutHeader` were run beside the new ones over generated grids (laid out,
sparse and mixed, with errors, blanks, text and logicals, ragged grids laid out only) with no difference.

## Left out

- The other `cellGrid` table readers (forecast evaluation, VAR, survreg, the graph functions, …) and the line readers
  of #450.
