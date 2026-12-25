# Paired-range readers on a reference too large to lay out (part of #722)

## Problem

`pairsFrom` read both lists through the blank-keeping range reader, which lays every place out, so a reference such as
`S!A1:XFD262144` answered `#ERROR!` (or held gigabytes) in `CORREL`, `SLOPE`, `STEYX`, the covariances and every other
function pairing two lists through it. The covariances' blank-cell check read the argument before it the same way.

## Fix

- `pairSides.ts`: `oversizedCells` keeps a reference too large to lay out as its stored cells, through
  `gridUnlessOversized`, the rule #608 and #648 use; `pairSide` reads any other argument whole, as before.
- `storedNumericPairs` (analysis-math.ts): the first error cell in either list, then #N/A for different sizes, then
  `numericPairs` over the places the first list keeps. It is the rule the pairing sums (`SUMXMY2`…) already applied
  inline; they now call it.
- `pairedSides` reads both sides in place: the first error cell in either, then #N/A for different sizes, then
  `numericPairs` over two laid-out lists as on main. Only a side kept as its stored cells is paired through its places,
  and a laid-out side is wrapped only beside a stored side of its size: copying a long laid-out list would hold several
  times its memory.
- `pairsFrom` pairs its two sides through it, so every caller (`CORREL`, `PEARSON`, `SLOPE`, `INTERCEPT`, `RSQ`, `STEYX`,
  `FORECAST*`, `COVAR`, `COVARIANCE.*`, `SPEARMAN`, `KENDALL`, `CORREL.TEST`, `PROB`, `ENTROPY`, `THEILSLOPES`,
  `SIEGELSLOPES`) reads such a reference by its stored cells.
- The covariances' blank-cell check takes the first error of such a reference from its stored cells.
- `cellAt` (sparseCells.ts) no longer builds a Map of the kept places, which throws past V8's Map size limit: a
  read keeping every place is indexed, any other is searched by its ascending places. A dense pair under the layout cap
  (`S!A1:XFD1025`) and a stored read keeping more cells than that limit both reached the Map through `keptPairs`. Every
  other `cellAt` caller (the criteria counts, the metric pairs, SUMPRODUCT's sparse path) gets the same lookup.

## Left out

A reference too large to lay out in a slot that reads one value (PROB's bounds, ENTROPY's base, the third argument of
CORREL.TEST and the robust slopes) still lays it out. That is every function's one-value slot, not these readers, so it
is split to #736.

## Unchanged on ordinary inputs

Two sides that are not too large to lay out are read by the same reader and paired by `numericPairs`, as on main. An
old-against-new run of generated paired formulas on generated sheets gave identical answers. No permanent property
covers `pairsFrom` itself: the `storedNumericPairs` property in `test_sparseProducts.ts` checks the pairing sums'
helper against the previous rule over the lists read whole, `cellAt`'s property in `test_sparseCells.ts` checks it
against a Map of the kept places, and the error-order cases in `test_pairedRangesOversized.ts` pin `pairedSides`.

## Tests

`tests/engine/test_pairedRangesOversized.ts`: the issue's formulas with the reference on either side, two such
references paired, a laid-out pair past the Map size limit, the covariance's blank-cell check, the same cells inside
and past the sheet pairing alike (also two references whose stored cells fall out of step), and the error order.
