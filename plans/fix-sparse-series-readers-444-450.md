# Huge blank references in the series and paired-list readers (#444, #450)

## Problem

A reference reaching far past the sheet (`S!A1:XFD262144`) given to a series function (DIFF, ARIMA, ETS, FFT, …)
or to a paired-list function (REGRESSION.SCORE, CLUSTER.AGREEMENT, the group trend test) answered `#ERROR!`: the
reader laid every place of the reference out before any shape, pairing or length check.

## Fix

- `lineReference.ts`: before a series reader lays a reference out, a reference past the sheet is read as its stored
  cells (`getSparseRangeValues`), and one that is neither one row nor one column answers `#VALUE!`, as a small block
  does. Used by `seriesArg`, `cellLineArg`, `lineWithMissingArg`, FFT's reader and CUT/QCUT's list reader. A line is still laid out as before;
  it has at most one sheet column or row of places.
- `storedMetricPairs` pairs two lists kept as their stored cells; `metricPairs` is that over lists laid out, proved
  equal to the previous `metricPairs` by an old-vs-new run over generated lists. `metricPairsArg` reads each side
  with `cellBlock`, so a list past the sheet is never laid out.
- A sheet that does not exist still answers `#REF!` (the sparse read is null for it and the old read raises it).

## Tests

`tests/engine/test_hugeSeriesReads.ts`: the issues' formulas, each with its required arguments, answer their small-block refusal at once, a missing
sheet's `#REF!`, a line past the sheet read as before, stored pairs equal to the same lists inside the sheet, and a
generated comparison of `storedMetricPairs` against `metricPairs`.

## Left for later (#450 stays open)

#450 also asks to check a line's logical length before laying it out. A one-row or one-column reference past the
sheet is still laid out (at most one sheet column of places) before a function's own point cap refuses it; the
answer is right, only the work is not bounded by the stored cells. Doing it means carrying the stored read through
`pointsArg` to each consumer while keeping each one's error order. FORECAST.ETS and its family read their values
and timeline densely too (#474).
