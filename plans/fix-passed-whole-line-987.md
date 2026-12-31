# fix: a whole column or row a LET or a catcher of a plain cell passes beside `:` keeps its whole-line extent (part of #987)

## Problem

`wholeReferences.ts` bounds every whole column or row standing alone as an operand to the sheets' data (`B:B` becomes
`B1:B<last data row>`) before the formula is evaluated. A whole reference written glued to `:` (`B:B:B3`) is left as
written and spans the grid, as Excel's does. One passed through a call beside `:` (`LET(x,B:B,x):B3`,
`IFERROR(A2,B:B):B3` with A2 an error) stands alone inside the call, so it was bounded, and the range the call passes
to `:` covered only the data: `ROWS(LET(x,B:B,x):B3)` answered the data's height where `ROWS(B:B:B3)` answers the grid's.

## Change

The rule is stated as what is PERMITTED; anything else is bounded as on main.

- `passedWholeLine.ts` `passedBesideRange`, read from the formula as the engine reads it (spaces beside `:` and
  brackets that change nothing already dropped, as Excel reads them alike): the whole reference is an argument of the
  call around it, which is a LET binding no name the reference's grid form writes as a column (`xfd` beside `1:1`, `b`
  beside `B:B`) whose plain reference (`plainLetReference`) is that reference, or an IFERROR or IFNA of two arguments
  whose first is a plain cell and whose second is that reference; the call's name stands right against its bracket, as
  Excel calls a function only then; and the call stands right against a `:` on either side.
- The line lays out within the engine's cap (`isTooLargeToLayOut`): one past it (`B:EZ`) is refused for its size
  wherever it is read cell by cell, so it is bounded as on main.
- `wholeReferences.ts` writes such a reference out to the whole grid, as it writes one read from the grid's size
  (`ROWS(B:B)`), and leaves it out of the size the other whole references share, as the glued written form is.
- Only where every other whole reference of the formula is read from the grid's size too (passed so, or read for its
  size as `ROWS(C:C)` is): a line bounded to the data beside one spanning the grid would no longer pair with it
  (`SUMPRODUCT(LET(x,B:B,x):B3,C:C)`), so such a formula is bounded as on main.
- Only where the cell's formula permits it (`alikeEachTime.ts` `passedLinesFor`): the formula as written names no
  defined name or table, and, bounded, answers alike each time (built-ins only, a database function counting as none;
  no draw, sampler or clock name; no name other than a plain one), calls nothing back (LAMBDA and the helpers that
  call a function back) and calls no INDIRECT, whose text writes a line the bounding never sees. Narrowed after a third
  round of findings against this rule: the bounded formula also holds no string literal (read by Excel's rules here
  and the evaluator's later), no character past ASCII (a name such as `ſUM` upper-cases to a built-in the evaluator
  does not call) and no space (an intersection may cut the passed line), and leaves no whole line as
  written (one the bounding did not read, such as `3:3%`), and is no longer than Excel holds a formula, which bounds
  the plain-name scan's work. Decided once per cell
  formula.
- `passedReference.ts` reads the passed reference's cells (a plain LET's answer check, a caught fallback's error check)
  with each grid-wide occurrence of that reference that lays out bounded to its sheet's data (`gridLinesBounded`): past
  the data every cell is blank, so the answer is alike, and no blank line of the grid is built. No other reference is
  bounded, since bounding one settles the spills it could hold, which an unread LET binding must not do. A range past the cap is left as
  written, so an explicit one (`B1:EZ1048576`) keeps its `#NUM!`.

## Left out (on #987)

- A catcher whose first argument is calculated (`IFERROR(NA(),B:B):B3`): its range fallback is admitted only as a small
  box of written values, which a whole line is not, so it is bounded to the data as on main.
- A fallback holding an error (#841), a whole reference passed anywhere but right beside `:`, one on a quoted sheet or
  on a sheet whose name a function answers to (`T!B:B`: the plain-name scan reads those as no plain name), a call
  written with a space before its bracket (`LET (x,B:B,x):B3`), a LET binding a column its line writes, a line past the
  layout cap, a formula calling INDIRECT, and a formula holding a string literal, a space or a whole line the bounding
  left as written.
- Where a passed line holds an error, the call reads as on main, but over the grid-wide reference; that reading builds
  the line, so it costs more than main's bounded one (the answer is main's).
- A whole reference passed by a LET or catcher that is not beside `:` (`ROWS(LET(x,B:B,x))`): bounded as on main.
- A formula holding another whole reference bounded to the data (`ROWS(LET(x,B:B,x):B3)+SUM(C:C)`).

## Verification

- `tests/engine/test_passedWholeLine.ts`: `passedBesideRange` in both directions; a generated check that each passed
  line beside `:` answers what the whole reference written in place answers (`PASSED_WHOLE_LINE_SEED`); the issue's
  cases; the refused formulas read as on main.
- Differential runs of main beside this branch over generated sheets and formulas: answers differ only where a whole
  reference is passed as permitted.
