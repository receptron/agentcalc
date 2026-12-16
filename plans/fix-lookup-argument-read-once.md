# Fix: VLOOKUP, HLOOKUP and MATCH calculate a written argument twice (#196, in part)

## Problem

Excel calculates every argument written in place before a lookup reads any, so the lookups first check the written
arguments for an error. That check evaluated each one, and the reader that used it (the table, the column or row
index, the range-lookup flag, the match type) evaluated it again. A pure argument gives the same value twice; a
volatile one (`RAND()`) could be checked from one draw and read from another within one call, and the handler did the work twice.

## Change

- `lookup.ts`: `writtenValues` calculates each argument after the first that is written in place, once, keyed by
  position, and stops at the first error as before. `firstWrittenError` reads the error from those values.
- `searchedTable`, `positionArgument` (VLOOKUP's column, HLOOKUP's row, MATCH's match type), `classicMatchType` and
  MATCH's written lookup array take the value already calculated; an argument that is not written in place (a
  reference, an array, a call answering a table) is read as before.
- `writtenNumber` is `numberArgument` over a value already calculated.

## Scope

- The guarantee is per call of the function: its check for a written error and the reader share one value. The
  evaluator also calculates some arguments before calling a function (MATCH over an array's match type, a computed
  table argument's `computedRangeError`); that is tracked in #228.
- #196 also names AGGREGATE, IMSUM, IMPRODUCT and ANOVA.RM; their readers are separate and stay open there. A census
  of every registered function found more outside #196's list; they are filed separately.

## Tests

- `tests/engine/test_lookupArgumentReadOnce.ts`: with a recording context, each computed argument of VLOOKUP, HLOOKUP
  and MATCH is evaluated once (every case is red before this change).
- Differential run (old `lookup.ts` beside the new one over generated VLOOKUP, HLOOKUP and MATCH formulas on a sheet,
  with references, arrays, written values, errors, empty and out-of-range arguments): identical answers.
