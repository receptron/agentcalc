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
- Re-expressed after rounds 1 and 2 as what is permitted: `keepsReading(text)` holds when every name in the argument is a
  reference, a logical or a call of a built-in that picks no argument, answers no reference, reads no formula text from
  cells and draws no chart (`SPARKLINE`). Calculating such an argument again decides nothing anew, and the chart drawn
  last stays the one the sheet shows. Both reuses (the fourth argument's reading and the value `withoutErrors`
  calculates) require it; `readsAsOneValue` is `keepsReading` plus the one-value rules.
- Everything else keeps main's path: a reference or a choice reaching one, an argument answering a table with errors
  kept, and a text with no call (nothing to draw).

## Verification

- `tests/engine/test_aggregateReferencesReadOnce.ts`: the five #196 examples (20, 20, 30, #VALUE!, 10) with one draw
  each, repeated and omitted arguments, AVERAGE / COUNT / COUNTA, a drawn error and a drawn table; answers recorded on
  main where a value is no faithful stand-in (`IF(TRUE,"3",0)`, `HSTACK("3")`, `EXPAND`, a catcher's union, …); both
  directions of `readsAsOneValue`, `keepsReading` and `writtenValue`; a drawn multi-cell table (`HSTACK(RAND(),A3,2)`
  with an error in A3) summed from its one reading, also against `=3+RAND()` in the same cell; a choice picking a table
  decided again as on main; a collapsed logical table (`HSTACK(TRUE)`) with errors kept and left out; an argument
  raising an error answering main's diagnostic; and the chart a cell shows, direct with options 1, 4 and 6 and behind a choice with
  options 2, 3, 6 and 7.
- Old-vs-new differential over generated AGGREGATE formulas (functions 1–13, options 0–7, arguments at the third,
  fourth and fifth places, repeated and omitted, over a column holding numbers, numeric text, text, TRUE, a blank,
  `=""`, an error and a nested SUBTOTAL), with RAND and RANDBETWEEN replaced by fixed values in both trees: no answer
  differs.

## Left open

A choice (`IF(RAND()<2,5,6)`), a table with errors kept, a one-cell table with errors left out (its reading collapses to
one value, so `RANDARRAY(1,1)` or `HSTACK(RAND())` is neither a table to write as its kept values nor a text reading as
one value), an argument that may draw a chart, an argument whose calculation raises an error (such as a call missing
arguments), and a call reaching a reference are still calculated by the function again. They need the shared calculation records of the #228 consult rather than a written stand-in.
