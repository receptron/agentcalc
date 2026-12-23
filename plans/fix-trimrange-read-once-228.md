# fix: TRIMRANGE of an array calculates its range once (#228 step 3, #226)

## Problem

`TRIMRANGE(SEQUENCE(3))` and `TRIMRANGE({1;2;3})` calculated the range more than once in one call. The reference-call
resolution (`resolveReferenceCalls` → `trimRangeReference` → `rangeArgumentError`) reads a computed range ahead for
the error it is and, finding none, leaves the call as written (an array is trimmed by the function itself); the call
then read the range again, through the evaluator's range-place check, and the handler read it once more through
`trimmedReference` and `arrayAnswered`. A volatile range (`RANDARRAY(3)`) is not read ahead
(`offsetReading.decidedAhead`), so it was already drawn once; the repeated reads were of ranges that answer alike.

## Decision (Codex consults on this step, posted on the PR)

The resolution's early rewrite of an erroring TRIMRANGE to its error stays: dropping the read ahead changed answers
in many consumers (`COUNT`, `OFFSET`'s base, an outer TRIMRANGE's mode order, `VLOOKUP`/`COUNTIF` of a nested call).
Instead the value read ahead is carried, within one call, to the readers after it:

- `evaluateNamed` creates the call's kept-value map before the resolution. For a TRIMRANGE call that is the whole
  formula being evaluated, the resolution reads its range through the same keeping reader as the range-place check
  (`rangeReadingOf`), which now answers a kept value before calculating. The handler's readers already serve kept
  values (#447).
- The handler keeps the value `trimmedReference` read for the range's error (`keptRangeRead`) and `arrayAnswered`
  answers it after checking the modes, so a handler called with a context that serves no kept value reads once too.

Both readings keep a value only under #447's rule (`readKeeping` in `computedRangeReads.ts`, shared now): not an
error, no random call made while reading it, and every name a reference, a logical or a built-in call that answers
alike, is not SPARKLINE and is not a database function. A SAMPLE, a function handed by name (`MAP(...,RANDBETWEEN)`), a
chart or database criteria are read again by the call as on main. The resolution's reader throws a failure that is no
formula error, as `tableValueOf` does, so the calculator still reports it. Nothing outlives one call.

## Verification

- `tests/engine/test_trimRangeReadOnce.ts`: one calculation of the range for computed arrays and modes in a cell
  (each case calculates twice on main), a mode outside 0 to 3, a RANDARRAY drawn once with the same draw, two
  identical RANDARRAY ranges drawn once each, erroring ranges answering as on main across COUNT, OFFSET, nested
  TRIMRANGE, VLOOKUP and COUNTIF, and the handler alone with a table-reading and a one-value-reading context.
- Old-vs-new differential over generated formulas (range texts × mode tails × wrappers, errors, unions, missing
  sheets, nested reference calls and draws): no answer differs.

## Left open

An argument the evaluator rewrites before the call reads it (a unary `+`, a percent, a written TRUE:
`TRIMRANGE(SEQUENCE(+3))`) is kept under its written text and not found by the call, so it is calculated twice, as
#447 leaves such arguments.

A TRIMRANGE inside another call (`SUM(TRIMRANGE(SEQUENCE(3)))`, `ROWS(...)`, `INDEX(...)`) still reads an alike range
more than once: each enclosing evaluation resolves the formula's reference calls again, and readers such as
`referenceNamedBy` resolve the call to test for a reference. Sharing those reads needs a value kept across calls,
which #228's consult rejected; they never change an answer, as only ranges that answer alike are read ahead.
