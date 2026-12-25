# fix: a series referencing a very long line is read from its stored cells (part of #450)

## Problem

ARIMA, ARIMA.FILTER, ARIMA.AUTO, STATESPACE.LEVEL, MANNKENDALL.TEST, CROSTON, ETS, ETS.AUTO,
HOLTWINTERS and THETA read their series through `pointsArg`, which lays the referenced line out place by place. A
whole column (`S!A1:A1048576`) is laid out in full before every one of them refuses it, either for its length or for
its missing points.

## Rule (settled with Codex on #450, comment 8051156912, item A)

The answers stay the same, and the work follows the sheet's stored rows and kept cells instead of the line's length: no
array or walk as long as the line, and the implicit tail past the stored area is skipped. `seriesPoints` keeps its
precedence: the first error that is not `#N/A`, then text that is not a number `#VALUE!`; a blank or `#N/A` place is
missing. Each consumer then applies its own checks and bound as before.

## Change

- `arima.ts`: `Points` carries `count`, the line's places. `pointsArg(args, context, longest)` takes the longest series
  its reader runs over (`MAX_POINTS`, or `MAX_TREND_POINTS` for MANNKENDALL.TEST). A reference to a line of more
  places than that, read through `getSparseRangeValues`, whose places are not all kept and whose sheet has no
  fillers, is checked over its kept cells with `seriesPoints` (errors, then text) and answered as a count with no
  points. Every reader refuses it: by its length (ARIMA, ARIMA.FILTER, STATESPACE.LEVEL, MANNKENDALL.TEST) or by
  its missing places (`completePointsArg`). A line within the bound, one whose places are all kept, one inside the
  sheet's stored area (the sparse read answers null there), any other argument and a sheet with fillers are laid out
  as before.
- `arima.ts`: ARIMA's `prepared` answers a series past `MAX_POINTS` before it builds any regressors; left-out exog
  is built there, after that check, rather than in `exogArgs`. Every refusal in `prepared` is `#NUM!`, so the answer
  is the same.
- `arima-args-math.ts`: `enoughPoints` checks the count it is given; `MAX_POINTS` is exported.

## Verification

- `tests/engine/test_longSeriesPoints.ts`: readers through a context whose laid-out read throws (a column, a row, past
  `MAX_TREND_POINTS`, a line of 2^32 places for ARIMA, ARIMA.FILTER, STATESPACE.LEVEL and CROSTON, kept errors, text
  and missing cells; the bound, all-kept and fillers cases laid out); whole-column formulas for every reader, options
  read ahead of the length, a stored error and text; a full-width row.
- A throwaway differential of the base and this branch over generated sheets and every reader, with exog and
  options, run with `yarn -s tsx <harness> <seed> <count>`: no differing answer.

## Left out

- A computed argument answering such a reference: #645.
