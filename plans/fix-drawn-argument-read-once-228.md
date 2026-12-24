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
  `evaluateKeepingBlanks` and keeps the value, an error included, for every later reading of the call; a calculation
  that throws is thrown again on every later reading, so each reader handles it as it handled the first.
- The evaluator's early error checks (an empty required argument, an error at a range place) read through the lift's
  kept values, so an operand the probe drew is weighed as drawn.
- The numeric range reader (`getRangeValues`, which IRR and MIRR use) is served from kept values as the other flat
  readers are; the evaluator hands the call that reader.
- `evaluator.ts` passes the keys for each named call; the draw check runs first, so a call drawing nothing scans no
  sibling.
- A kept error read as a table at one of the call's range places fails the call with it, as the same error written there
  does (`LET` binds it so); anywhere else it is that cell.
- `arrayEvaluation.ts`: a call operand that fails while a call is lifted hands its error to the keeper, and
  `operandKeeper` keeps the error of an operand that draws, so `IFERROR(XLOOKUP(…,drawn),…)` reads the error the lift
  saw instead of drawing again; when a later operand fails, the values of those read before it are kept too (any shape for a drawing operand,
  one cell for another, as `operandKeeper` permits).

## Verification

- `tests/engine/test_drawnArgumentReadOnce.ts`: drawn table arguments of XLOOKUP, SUMIF, AVERAGEIF, COUNTIF and VLOOKUP
  answer as the argument bound by `LET` (fails on main); draw counts pinned; an argument written twice, one with a
  callback inside and one beside a chart draw as on main.
- Scratch differential over generated shapes × drawn arguments, comparing each formula with its `LET`-bound form on main
  and on the branch: every pair equal on main stays equal, and the pairs that move are XLOOKUP's and AVERAGEIF's.

## Left out

- A one-value draw (`RAND()`, `RANDBETWEEN`) at a range place: the flat range and criteria readers serve only calls that
  answer tables.
- A drawn argument inside a larger argument, written twice, beside a callback or bare name, or in a Database function:
  that call keeps no draw for it. A call nested inside still keeps its own drawn arguments, so the cell's answer can
  still change (`=IFERROR(RANDARRAY(1),XLOOKUP(1,A1,RANDARRAY(1)))`, where the inner XLOOKUP keeps its draw).
- An argument the evaluator lifts element by element (#546).
- A call with more arguments than Excel allows one call: `drawnArgumentKeys` names none of its arguments, so the
  per-argument scan stays bounded (the lift probe's keep is unchanged and may still keep one), and a failed lift probe
  of such a call (counted by its arguments, not its array operands) does not replay the operands read before the failing one (the failing one's error is still handed over, once).
- A choosing call (`XLOOKUP`) with a drawn argument inside an aggregate: the pick path refuses a call that may
  answer anew, so it is evaluated whole and fails on a drawn error at its range place (#557).
