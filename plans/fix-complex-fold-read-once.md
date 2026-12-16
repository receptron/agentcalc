# Fix: IMSUM and IMPRODUCT calculate a one-value argument twice (#196, in part)

## Problem

`everyComplex` in `complex.ts` calculates each argument that is not a reference to tell a value from an array. For a
value that is not a blank reference it then read the argument again through `complexArgument`, which calculated it a
second time. A volatile argument (`RAND()`) could be checked from one draw and combined from another. References and
arrays were read once already.

## Change

- `everyComplex` reads the complex number from the value it already has: a blank reference is still empty text, as
  `argumentValue` reads it, and the value goes through `complexOfValue` as before.

## Scope

- The guarantee is per call of the function: its own reads share one calculation. Checks the evaluator makes before
  calling a function are tracked separately.
- #196's other functions (AGGREGATE, ANOVA.RM) have their own readers; the lookups are in #225.

## Tests

- `tests/engine/test_complexFoldReadOnce.ts`: a context records every read, in order, with the reader that made it:
  with `evaluateFormula` alone and with a sheet's `evaluateValue` too, each computed argument is read once (every case
  is red before this change, and the sheet case is red if only the `evaluateValue` path reads again).
- Differential run (old `complex.ts` beside the new one over generated IMSUM and IMPRODUCT formulas on a sheet, with
  complex text, numbers, logicals, empty and blank cells, arrays, ranges, unions and errors): identical answers.
