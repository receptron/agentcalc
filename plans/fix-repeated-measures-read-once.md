# Fix: ANOVA.RM and MANOVA read each data argument twice (#196, in part)

## Problem

`repeated-measures.ts` read each data argument's grid in `firstDataError` (the check for an error cell, which comes
before has_header and the shape check), then again in `linesAt` / `lineArg` / `cellGrid` to read its lines. A computed
argument was calculated twice per call, and a reference was read twice.

## Change

- `gridsAt` reads the data arguments once; `firstDataError` and `linesOf` / `lineOf` take those grids. The order of
  the checks (error cell, has_header, shape) is unchanged.

## Scope

- Answers are unchanged for arguments that give the same cells whenever they are read. A volatile argument
  (`RANDARRAY`) now answers from the draw that was checked for error cells, where main answered from a later draw: with
  one read there is no later draw, and that is the point of the change.
- The guarantee is per call of the function. Checks the evaluator makes before calling a function are #228.
- #196's other entry, AGGREGATE, reads its referenced argument through a separate path and is left there.

## Tests

- `tests/engine/test_repeatedMeasuresReadOnce.ts`: a context records every reference read, in order; each data
  argument is read once and the answer is still a table; with references that change between reads, the answer is the
  first draw's (red before this change).
- Differential run (old `repeated-measures.ts` beside the new one over generated ANOVA.RM and MANOVA formulas on
  generated sheets: headers, short spans, blocks, error and text cells, computed and literal arguments, flags):
  identical answers, tables and errors alike.
