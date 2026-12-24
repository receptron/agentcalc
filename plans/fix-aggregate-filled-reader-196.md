# AGGREGATE's reference form reads a drawn table once (#196)

## Problem

`AGGREGATE` with functions 1–13 reads a computed table argument once to tell its kind and again through the inner
function's filled-cells reader (`getFilledRangeValues`), which the per-call kept values did not serve. A drawn table
such as `RANDARRAY(2)` was drawn twice, so `=AGGREGATE(9,4,A1:A3,RANDARRAY(2))` summed a second draw and a later
`RAND()` in the cell got a later draw; with errors left out, `RANDARRAY(1,1)` was drawn three times.

## Approach

- `withComputedRanges` serves `getFilledRangeValues` from kept values for calls that answer tables, projecting a kept
  value as the filled-cells reader projects a called table (`calledRangeCells` with blanks skipped).
- The evaluator hands the call that reader instead of the context's.

## Verification

- `tests/engine/test_drawnArgumentReadOnce.ts`: AGGREGATE's reference form added to the shapes answered as the argument
  bound by `LET`, and draw counts for a table and a one-cell table with errors left out; they fail without the change.
- Generated formulas over the functions that use the filled-cells reader, with deterministic table arguments, answer as
  on main.

## Left out

- A choice of references (`IF(RAND()>0.5,A1:A3,B1:B3)`) at the reference form is still decided twice (#279).
