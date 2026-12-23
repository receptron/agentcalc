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
- as values keeping blanks (`getRangeValuesKeepingBlanks`) only for a table expression (`answersTable`), which that
  reading calculates to the same cells (blank elements as 0). For any other text that reading calculates nothing (a
  written `2` as known_y reads as no values, as on main), so it is not served.

A reference is read as written: reading it calculates nothing, and its blank cell is "" in the table but 0 as one
value. `fitDataError` now takes the grids read once (`fitGrids`), which the fit's values reuse.

TREND and GLM no longer read the argument a second time. An argument that draws once when calculated now answers as
the same number bound by LET (`LET(d,RAND(),TREND(…,d))`), and later draws in the cell follow from one draw. One that
draws twice on its own (`ABS(RANDARRAY(1))` does, with or without TREND) still does, and a failure the table's reading
caught is thrown again by the values reading, as it was thrown there (`SORT(1/0)` as new x is `#DIV/0!`). A drawn logical or text is drawn once too, but binding it by LET is not the same argument
(`TREND(…,RAND()>0)` reads TRUE as 1, the bound name does not), as on main.

## Verification

- `tests/engine/test_regressionScalarReadOnce.ts`: one call of the drawing or computing function for new x (numbers,
  logicals and text in a one-cell table), known_y, known_x and trials forms (each is called twice on main); a drawn
  number answering as its LET-bound form; one-value forms, written known data and blank or empty trials answering as
  on main.
- Old-vs-new differential over generated TREND and GLM formulas (references, blanks, text, errors, computed arrays
  with blanks, choices, LET, draws, missing sheets): no answer without a draw differs; with the random functions
  replaced by fixed values in both trees, no answer differs. Removing the reference rule or the table-expression rule
  changes answers there.

## Left open

A choice that picks the argument (`IF(RAND()>0.5,1,2)` as new x, `CHOOSE(1,RAND())`) is read by the choice reading
first and is still calculated twice, and so is a LET that reading writes out (`LET(v,1,REDUCE(v,{100},RANDBETWEEN))`,
whose bare callback `evaluatesAlike` does not see; `ABS` of it draws twice without TREND) and the call under an `IFERROR` that calculates its value argument twice
(`IFERROR(1/(RANDARRAY(1,1)>2),0)` does so without TREND); other #228 steps follow.
