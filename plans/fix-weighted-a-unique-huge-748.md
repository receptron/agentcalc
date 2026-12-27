# Fix: the weighted statistics, the A functions and the unique counts on a reference too large to lay out (part of #748)

## Problem

`AVERAGE.WEIGHTED`, `MEDIAN.WEIGHTED`, `PERCENTILE.WEIGHTED`, `STDEV.WEIGHTED`, the A functions (`AVERAGEA`, `MAXA`,
`MINA`, `VARA`, `VARPA`, `STDEVA`, `STDEVPA`), `COUNTUNIQUE`, `COUNTUNIQUEIFS` and `META.ANALYSIS` laid every
reference out, so a huge, mostly blank one such as `S!A1:XFD262144` answered #ERROR!.

## Approach

Follow the stored-cell readers of #722: a reference too large to lay out is read through `oversizedCells` as its
stored cells, and every reader here skips a blank cell, so the stored cells give the same answer as the cells laid out.

- A functions (`argumentCountingText`, descriptive.ts): the stored values are counted as reference cells, and each
  filled cell reading as "" (a formula's or a spill's) counts as a 0: the sheet's filled cells less the non-empty
  stored values, as `emptyTextZeros` counts them for a laid-out range.
- Weighted statistics (`pairsAt`, sheets-statistics.ts): when a side is stored, `storedWeightedPairs` checks the
  shape (#VALUE! for another one), then pairs the sides through `pairedSides`: the first error cell, values before
  weights, then the places where both hold a number. Two tables keep `weightedPairs`.
- `COUNTUNIQUE`: a stored reference stands for its stored values. `COUNTUNIQUEIFS` compares the shape a huge
  reference is written with, and reads the matched values through `matchedFilledValues`, which leaves out the blank
  cells past the sheet; a blank cell counts for no value, so the count is unchanged.
- `META.ANALYSIS`: a stored effects or variances side is paired by shape and error cells as `pairingError` does, and
  only a stored side's places can hold a study; labels must share the shape and are read at the same places.

## Tests

`tests/engine/test_aggregatesOversized.ts`: an empty huge reference (#DIV/0!, 0, or the other arguments' answer);
#VALUE! for a side of another shape; generated stored cells, each sheet with its own rows and row lengths, against the
same cells laid out, each formula required to answer more than an error at least once; the first error cell, values
before weights.
