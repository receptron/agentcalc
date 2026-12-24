# Fix: a drawn table argument is calculated once per call (part of #228)

## Problem

A whole argument that draws (`RANDARRAY`, `RAND`, `RANDBETWEEN`, …) at a table place was calculated by each of the
call's readers: XLOOKUP read its return array ahead and again per reading, SUMIF and AVERAGEIF read their range twice.
Each reading drew anew, so the answer mixed draws (`=SUMIF(1/(RANDARRAY(3)>0.5),">0.5")` was `#DIV/0!`) and a later
`RAND()` in the cell got a later draw. Bound by `LET`, the same argument is drawn once.

## Approach

- `computedRangeReads.ts`: `drawnArgumentKeys(name, args)` names the whole arguments that call something answering anew,
  under the same guards the read-ahead keeping uses: written once in the call, no other argument handing a callback, the
  call and every call inside the argument built-ins that read no formula text from cells, no bare name and no chart.
- `withComputedRanges` takes those keys; the first served reading of such an argument calculates it with
  `evaluateKeepingBlanks` and keeps the value, an error included, for every later reading of the call.
- `evaluator.ts` passes the keys for each named call.

## Verification

- `tests/engine/test_drawnArgumentReadOnce.ts`: drawn table arguments of XLOOKUP, SUMIF, AVERAGEIF, COUNTIF and VLOOKUP
  answer as the argument bound by `LET` (fails on main); draw counts pinned; an argument written twice, one with a
  callback inside and one beside a chart draw as on main.
- Scratch differential over generated shapes × drawn arguments, comparing each formula with its `LET`-bound form on main
  and on the branch: every pair equal on main stays equal, and the pairs that move are XLOOKUP's and AVERAGEIF's.

## Left out

- A one-value draw (`RAND()`, `RANDBETWEEN`) at a range place: the flat range and criteria readers serve only calls that
  answer tables.
- A drawn argument inside a larger argument, written twice, beside a callback or bare name, in a Database function, or
  inside `IFERROR`.
- An argument the evaluator lifts element by element (#546).
