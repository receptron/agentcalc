# fix: AGGREGATE's reference form calculates a computed argument once (#228 step 5, #196)

## Problem

AGGREGATE's reference form (functions 1–13) calculated a computed argument while telling its kind (`readFourth`
through `referenced()`) and while dropping its errors (`withoutErrors` through `evaluateValue`), then handed the
argument's text to SUM, COUNT, … which calculated it again. A drawing argument was told from one draw and summed from
another: with the draws 10, 20, 30, `AGGREGATE(9,4,A1:A4,K())` was 30, `AGGREGATE(9,6,A1:A4,K())` 40.

## Decision (step 5 of the Codex design consult on #228, settled with Codex for this step)

Carry the value already calculated into what the function is handed, only where that value is a faithful stand-in:

- `aggregateCalculated.ts` names the case: `readsAsOneValue(text)` holds for a call of built-ins that answer no reference
  and pick no argument, answering no table, with no range operator, spill reference, sheet name or union; `writtenValue`
  writes a number, text, logical or error as the operand reading as it.
- The fourth argument reuses `readFourth`'s value; with errors left out a calculated table reuses it as well, since it is
  written as its kept values either way.
- `withoutErrors` writes the one value it calculated as that value, so the function does not calculate it again.
- `drawsNoChart(text)` keeps both reuses off an argument that names `SPARKLINE`, names a function a call may invoke, or
  calls a database function or a name of no built-in: calculating it again may draw a chart, and the sheet shows the
  chart drawn last (as `computedRangeReads.ts` decides for cached values).
- Everything else keeps main's path: a reference or a choice reaching one, an argument answering a table with errors
  kept, and a text with no call (nothing to draw).

## Verification

- `tests/engine/test_aggregateReferencesReadOnce.ts`: the five #196 examples (20, 20, 30, #VALUE!, 10) with one draw
  each, repeated and omitted arguments, AVERAGE / COUNT / COUNTA, a drawn error and a drawn table; answers recorded on
  main where a value is no faithful stand-in (`IF(TRUE,"3",0)`, `HSTACK("3")`, `EXPAND`, a catcher's union, …); both
  directions of `readsAsOneValue`, `drawsNoChart` and `writtenValue`; a drawn multi-cell table (`HSTACK(RAND(),1/0,2)`)
  summed from its one reading, and the chart a cell shows with options 1, 4 and 6.
- Old-vs-new differential over generated AGGREGATE formulas (functions 1–13, options 0–7, arguments at the third,
  fourth and fifth places, repeated and omitted, over a column holding numbers, numeric text, text, TRUE, a blank,
  `=""`, an error and a nested SUBTOTAL), with RAND and RANDBETWEEN replaced by fixed values in both trees: no answer
  differs.

## Left open

A choice (`IF(RAND()<2,5,6)`), a table with errors kept, a one-cell table with errors left out (its reading collapses to
one value, so `RANDARRAY(1,1)` or `HSTACK(RAND())` is neither a table to write as its kept values nor a text reading as
one value), an argument that may draw a chart, and a call reaching a reference are still calculated by the function
again. They need the shared calculation records of the #228 consult rather than a written stand-in.
