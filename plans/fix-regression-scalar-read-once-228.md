# fix: TREND at one new x and GLM's trials calculate each argument once (#228 step 4)

## Problem

`TREND(known_y, known_x, new_x)` at one new x read new_x twice: once as a table (`gridArg`, to tell one new x from a
table of them) and again as one value (`singleNewX`). It then read known_y and known_x as tables for their errors
(`fitDataError`) and again as values for the fit. `GLM`'s binomial trials, given as one value, were read as a table
(`trialsArg` → `gridArg`) and again as one number (`optionalNumberArg`). A drawn argument (`RAND()`, `RANDARRAY(6)`,
`RANDBETWEEN(3,5)`) was drawn twice, the answer taken from the second draw, and every later draw in the cell shifted.

## Decision

The table already read answers the second reading of the same argument text, once (`withTableRead` in
`src/engine/functions/tableReadServed.ts`):

- as one value (`evaluateFormula`) from a one-cell table;
- as values keeping blanks (`getRangeValuesKeepingBlanks`) from a table of numbers. known_y and known_x reach that
  reading only after `regressionData` read every cell as a number, so this is every table that reaches it.

A reference is read as written: reading it calculates nothing, and its blank cell is "" in the table but 0 as one
value. `fitDataError` now takes the grids read once (`fitGrids`), which the fit's values reuse.

A drawn argument now answers as the same argument bound once by LET (`LET(d,RAND(),TREND(…,d))`), and later draws in
the cell follow from one draw.

## Verification

- `tests/engine/test_regressionScalarReadOnce.ts`: one call of the drawing or computing function for new x, known_y,
  known_x and trials forms (each is called twice on main); a drawn argument answering as its LET-bound form; one-value
  forms answering as on main.
- Old-vs-new differential over generated TREND and GLM formulas (references, blanks, text, errors, computed arrays
  with blanks, choices, LET, draws, missing sheets): no answer without a draw differs; with the random functions
  replaced by fixed values in both trees, no answer differs. Removing the reference rule changes answers there.

## Left open

A choice that picks the argument (`IF(RAND()>0.5,1,2)` as new x, `CHOOSE(1,RAND())`) is read by the choice reading
first and is still calculated twice; other #228 steps follow.
