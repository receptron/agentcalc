# fix: a series referencing a very long line is read from its stored cells (part of #450)

## Problem

ARIMA, ARIMA.FILTER, ARIMA.AUTO, STATESPACE.LEVEL, MANNKENDALL.TEST, CROSTON, ETS, ETS.AUTO,
HOLTWINTERS and THETA read their series through `pointsArg`, which lays the referenced line out place by place. A
whole column (`S!A1:A1048576`) is laid out in full before every one of them refuses it, either for its length or for
its missing points.

## Rule (settled with Codex on #450, comment 8051156912, item A)

The answers stay the same, and the work follows the stored cells instead of the line's length. `seriesPoints` keeps its
precedence: the first error that is not `#N/A`, then text that is not a number `#VALUE!`; a blank or `#N/A` place is
missing. Each consumer then applies its own checks and bound as before.

## Change

- `arima-args-math.ts`: `storedSeriesPoints`, the series' points from a sparse read: `seriesPoints` over the kept
  cells, each placed at its own place, every other place missing.
- `arima.ts`: `pointsArg` reads a reference to a line longer than `MAX_POINTS` (no fit runs over more) through
  `getSparseRangeValues` when the sheet keeps blanks as blanks (no fillers); a shorter line, any other argument and a
  sheet with fillers are laid out as before. ARIMA's `prepared` answers a series past `MAX_POINTS` with its `#NUM!`
  before it builds the regressors of every point: every refusal in it is `#NUM!`, so the answer is the same.

## Verification

- `tests/engine/test_longSeriesPoints.ts`: `storedSeriesPoints` on its own; the readers through a context whose
  laid-out read throws; whole-column and full-width-row formulas for each consumer's refusal, a stored error and text.
- A throwaway differential of the base and this branch over generated sheets (long columns and rows holding numbers,
  blanks, empty text, `#N/A`, other errors and text) and every consumer, run with
  `yarn -s tsx <harness> <seed> <count>`: no differing answer.

## Left out

- A computed argument answering such a reference: #645.
