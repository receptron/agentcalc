# Fix: FORECAST.SCORE and DM.TEST on a reference too large to lay out (part of #748)

## Problem

`FORECAST.SCORE` (actual, forecast and training series) and `DM.TEST` (all three series) laid every reference out, so a
huge, mostly blank one such as `S!A1:XFD262144` answered #ERROR!.

## Approach

- A series argument too large to lay out is kept as its stored cells (`oversizedCells`), any other read as before.
- `pointColumns` reads the series through the survival readers' `firstError` and `filledRows` (`SubjectColumn`,
  survival-subjects.ts): the first error in argument order, then #N/A for different lengths, then the rows every series
  fills, read only at the places of the stored series keeping fewest. #CALC! for no row and #VALUE! for a point that is
  no number follow as before.
- `forecastColumns`: errors in actual then forecast, then an interval's bounds. A stored forecast is never one row,
  one column or two of either, so its bounds are #N/A, as `intervalBounds` answers for any other shape.
- `trainingPoints` keeps a stored series once its cells are numbers or blank; `seasonalDifferences` then pairs each
  stored point with the place a season before it, in order, as the laid-out series pairs them.

## Tests

`tests/engine/test_forecastOversized.ts`: an empty huge reference (#CALC!, #DIV/0!); #N/A for another length and for an
interval's bounds; generated stored series against the same cells laid out (the training series along one row, where
a season pairs the same places at any width), each formula required to answer more than an error at least once; the
first error cell, actual before forecast; #VALUE! for a training point that is no number; a season of a full row pairing
each training point with the one above it. `tests/engine/oversizedEquivalence.ts` holds the generated sheets and the
comparison these suites share.
