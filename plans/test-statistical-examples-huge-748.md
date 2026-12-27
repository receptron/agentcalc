# Test: every Statistical example on a reference too large to lay out (closes #748)

## Problem

#748 found Statistical readers that laid a huge, mostly blank reference (`S!A1:XFD262144`) out and answered #ERROR!.
The merged parts of #748 fixed each family with its own suite, but nothing re-runs the sweep that found them, so a new
function or example reading such a reference the old way would go unnoticed.

## Approach

- `tests/engine/test_statisticalExamplesOversized.ts` generates the sweep from the registry: each Statistical
  function's example, with each range it writes swapped in turn for the huge reference on an empty sheet, must not
  answer #ERROR!.
- The swaps owned by other issues are listed with their owner and left out: the one-value x of `INTERP`, `SPLINE` and
  `KDE`, lifted element by element (#736, whose answer is an owner decision); an operator or nested `TRANSPOSE` over
  the reference (#850). A listed swap the registry no longer writes fails the suite, so the list only shrinks.
- Every function #748 named must be handed the reference directly, as a whole argument of one call to it, by a swap the
  suite calculates, so a changed example cannot drop a family from the sweep.
- The example's other ranges are read on the empty sheet: on the formula's own sheet a range holding its cell is circular
  and answers #REF! before the reader runs.

## Not changed

No engine code. The lifted x of `INTERP`, `SPLINE` and `KDE` still runs without answering; that is #736's.
