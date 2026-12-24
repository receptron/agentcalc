# fix: FORECAST.ETS family reads a reference past the sheet by its stored cells (#474)

## Problem

`FORECAST.ETS`, `FORECAST.ETS.CONFINT`, `FORECAST.ETS.SEASONALITY` and `FORECAST.ETS.STAT` read the values and
the timeline through `getRangeGrid(...).flat()`, laying out every place of a reference reaching past the sheet
before the size and error checks. A huge blank reference answered `#ERROR!`.

## Change

- `cellsOf` (forecast-ets.ts) reads a grid reference through `context.getSparseRangeValues`, the reader #472 and
  #516 use: `SparseCells` for a reference past the sheet, the flat grid otherwise.
- etsSeries.ts takes either side (`SeriesSide`): the size check compares logical sizes; the first error is the
  earliest place holding one in either side, the value's ahead of the time's at the same place; pairs are read
  from the timeline's stored places, since a pair needs a numeric time.

## Proof

- A property test compares each side kept sparse with the same side laid out, for `prepareSeries` and
  `cellsError`, over generated series (seed printed; rerun with ETS_SPARSE_SEED).
- Engine tests: a huge blank reference answers as a small blank block, a whole-sheet reference over data as the
  bounded one, sizes that differ `#N/A`, and the first error by place.

Part of #450 (the other readers it names stay for later PRs).
