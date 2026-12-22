# Fix: the listwise table readers build every cell of a huge blank reference (#42)

## Problem

`=PCA(S!A1:XFD262144)` on an empty sheet `S` was `#ERROR!`: `cellGrid` read the sole reference through
`getRangeGrid`, which lays out every place of the block, and the array of billions of blank cells exceeded
JavaScript's array length (`RangeError: Invalid array length` from `pushPlacesPastGrid`). The answer over a blank
block is `#DIV/0!` (no complete rows), as over a small one. Reproduced in the engine for PCA, FACTOR.ANALYSIS and
KMEANS before the change.

## Scope

The readers that keep only a table's complete numeric rows (completeRows.ts) and so never need the blank places:

- PCA and FACTOR.ANALYSIS (`tableArg`, multivariate.ts), with the header row
- DISTANCE.MATRIX, MAHALANOBIS, KMEANS (data and start centres), LINKAGE, CLUSTERS, DBSCAN (clustering.ts)
- PLS and CCA (both blocks), NMF (latent-variables.ts)
- SCALE, POLYFEATURES, SPLINEFEATURES, and the geometry tables (POLYGON.*, POINT.IN.POLYGON, CONVEXHULL, NEAREST)

Left as they are: the other `cellGrid` callers, which read the blank places as cells (reshaping, IMPUTE, DUMMIES,
the label columns of the cluster scores, PARTIAL.CORREL's flattened columns, the reliability tables). A huge blank
reference there is still `#ERROR!`; their answers are often as large as the block itself.

## Change

- `src/engine/functions/cellBlock.ts` (pure): a table argument as read, `CellArray | SparseGrid`, and what the listwise
  readers ask of it: first error in reading order, height, one row, and its complete rows below the first `skipped`
  rows. The sparse form groups the kept numbers by row; a row is complete when it holds as many numbers as the block
  has columns, so the blank places past the sheet are never listed.
- `completeRows.ts`: `sideBySide`, two tables' complete rows joined row by row (PLS and CCA).
- `table-args.ts`: `cellBlock` reads a sole reference through `getSparseRangeValues` when it reaches past the sheet
  (as `matrixArg` already does), else through `cellGrid`; `completeRowsArg` is its complete rows.
- What the sparse read permits: a block too large to lay out cell by cell (the engine's cap, just under the size at
  which the dense read failed) is answered only while it has no complete row. With a complete row it is `#NUM!`:
  its rows would carry its width into fits (covariance, distances) that the dense read never reached. A block within
  the cap reaches the same code with the same rows as before.
- `completeRows.ts`: `alignedRows`, and DISTANCE.MATRIX's `alignedSquare`, answer `#NUM!` for an answer of more cells
  than the cap, checked before the result is expanded onto the original rows (after the reads' own error checks and,
  for DISTANCE.MATRIX, the metric). This is a project cap, not a reproduction of the old limit: it
  also refuses answers the old code built from a narrow reference (NEAREST with a large k over a whole column, a
  DISTANCE.MATRIX square of many thousands of rows), recorded as a limit.
- The callers above read through these. Error order (X's errors, then Y's; the header's before has_header's own) and
  the block's dimensions are kept.

## Verification

- Old and new engines side by side over generated small sheets (numbers, blanks, text, logicals, error cells,
  formulas answering ""), ranges inside and past the populated grid, every function above with and without headers
  and second blocks: no answer differs. Breaking the completeness rule in the sparse path makes them differ.
- `tests/engine/test_cellBlock.ts`: the sparse and laid-out forms of generated blocks agree on every question; edge
  inputs (no rows left, no place kept, an error in a skipped row, billions of places); `sideBySide` against the
  joined table; the functions over `S!A1:XFD262144` answer at once, and a tall reference past the data answers as the
  reference ending at the data.
