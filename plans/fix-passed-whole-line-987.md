# fix: a whole column or row a LET or a catcher of a plain cell passes beside `:` keeps its whole-line extent (part of #987)

## Problem

`wholeReferences.ts` bounds every whole column or row standing alone as an operand to the sheets' data (`B:B` becomes
`B1:B<last data row>`) before the formula is evaluated. A whole reference written glued to `:` (`B:B:B3`) is left as
written and spans the grid, as Excel's does. One passed through a call beside `:` (`LET(x,B:B,x):B3`,
`IFERROR(A2,B:B):B3` with A2 an error) stands alone inside the call, so it was bounded, and the range the call passes
to `:` covered only the data: `ROWS(LET(x,B:B,x):B3)` answered the data's height where `ROWS(B:B:B3)` answers the grid's.

## Change

The rule is stated as what is PERMITTED; anything else is bounded as on main.

- `passedWholeLine.ts` `passedBesideRange`, read from the text alone: the whole reference is an argument of the call
  around it, which is a LET whose plain reference (`plainLetReference`) is that reference, or an IFERROR or IFNA of two
  arguments whose first is a plain cell and whose second is that reference; and the call, unbracketed, stands right
  against a `:` on either side.
- `wholeReferences.ts` writes such a reference out to the whole grid, as it writes one read from the grid's size
  (`ROWS(B:B)`), and leaves it out of the size the other whole references share, as the glued written form is.
- Only where every other whole reference of the formula is read from the grid's size too (passed so, or read for its
  size as `ROWS(C:C)` is): a line bounded to the data beside one spanning the grid would no longer pair with it
  (`SUMPRODUCT(LET(x,B:B,x):B3,C:C)`), so such a formula is bounded as on main.
- Only where the cell's formula permits it (`alikeEachTime.ts` `passedLinesFor`): the formula as written names no
  defined name or table, and, bounded, answers alike each time (built-ins only, a database function counting as none;
  no draw, sampler or clock name; no name other than a plain one) and calls nothing back (LAMBDA and the helpers that
  call a function back). Decided once per cell formula.
- `passedReference.ts` reads the passed reference's cells (a plain LET's answer check, a caught fallback's error check)
  with each grid-wide reference bounded to its sheet's data (`gridLinesBounded`): past the data every cell is blank, so
  the answer is alike, and no blank line of the grid is built.

## Left out (on #987)

- A catcher whose first argument is calculated (`IFERROR(NA(),B:B):B3`): its range fallback is admitted only as a small
  box of written values, which a whole line is not, so it is bounded to the data as on main.
- A fallback holding an error (#841), a whole reference passed anywhere but right beside `:`, one on a quoted sheet or
  on a sheet whose name a function answers to (`T!B:B`: the plain-name scan reads those as no plain name).
- A whole reference passed by a LET or catcher that is not beside `:` (`ROWS(LET(x,B:B,x))`): bounded as on main.
- A formula holding another whole reference bounded to the data (`ROWS(LET(x,B:B,x):B3)+SUM(C:C)`).

## Verification

- `tests/engine/test_passedWholeLine.ts`: `passedBesideRange` in both directions; a generated check that each passed
  line beside `:` answers what the whole reference written in place answers (`PASSED_WHOLE_LINE_SEED`); the issue's
  cases; the refused formulas read as on main.
- Differential runs of main beside this branch over generated sheets and formulas: answers differ only where a whole
  reference is passed as permitted.
