# fix: a LET or catcher range end naming a cell that holds an error answers the reference (#841)

## Finding

Beside `:`, `passedReference.ts` passed an IFERROR, IFNA or LET only where the reference it answers held no error:
`answersAgree` read any error as disagreeing, and the catcher forms checked each passed cell with `holdsNoError`.
Such a call then passed nothing and the range read the call's value, the cell's error: with A1:A5 = 1..5 and
B3 = 1/0, `=ROWS(LET(x,B3,x):A5)` and `=ROWS(IFNA(B3,A1):A5)` answered #DIV/0!, where `=ROWS(B3:A5)` and the IF
spelling `=ROWS(IF(TRUE,B3):A5)` answer 3.

## Target

Excel: a reference-answering LET, IFNA or IFERROR beside `:` yields the reference; a cell's error is read only where
the range's cells are read (`SUM` of the range still answers it, `ROWS`, `COUNT`, `ISREF` do not).

## Fix

What is permitted, unchanged in shape: the forms `passedReference.ts` already lists. Within them, a passed reference
is now the call's answer whatever its cells hold:
- IFERROR or IFNA with a plain-cell first argument: that cell where the call does not catch its value; the second,
  a plain reference, where it does. Neither is read for errors any more.
- A calculated first argument with a one-cell or written-values range fallback: the fallback where the call catches
  the first's one value, without reading the fallback.
- LET: kept only where the LET answers what its reference does (`answersAgree`), which now reads each cell as IFERROR
  reads it (a number that is not finite as #NUM!) and lets errors of one code agree, as equal values already did.
Anything outside the permitted forms reads as before.

## Checked

- Generated formulas (catchers, LETs, nested catchers, IF-bound LETs over error, value, blank and range cells, each
  beside seven readers), old against new: every changed answer equals the formula with the reference Excel passes
  written in the call's place. Formulas still differing from that written form differ on main too, for restrictions
  this change does not touch (nested catchers, a `(F8)` or IF first argument, a decided LET under `COUNTBLANK` or
  calling NA, a fallback range holding formulas).
- New `tests/engine/test_errorHoldingRangeEnd.ts`: the issue's rows, the fallback and LET-bound forms, and a seeded
  comparison against the written cell, red on main.
