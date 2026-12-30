# fix: a catcher beside ':' with a calculated first argument passes a fallback of several written cells (#957)

## Problem

With A1 = 1, A2:A3 blank and A4 = 5, `=SUM(IFERROR(1/0,A1:A2):A3)`, `=SUM(IFNA(NA(),A1:A2):A4)` and
`=SUM(IFERROR(RAND()/0,A1:A2):A4)` answered `#VALUE!`. The same catcher with a plain-cell first argument
(`IFERROR(B3,A1:A2)`, B3 = 1/0) and the LET form (`LET(d,IFERROR(1/0,A1:A2),SUM(d:A4))`) pass the fallback range, as
Excel does. `passedReference.ts` read a calculated first argument ahead only beside a fallback of one plain cell (#715
round 5): with several cells, a caught fallback holding an error could not be written as one error code in the call's
place, and deciding that only after reading the first argument would discard that read, so each level of a nest would
read the levels inside it again.

## Rule (what is permitted)

A third fallback shape for the calculated first argument, beside the one plain cell: a plain range reference (`A1:A1`
included, which the LET form also passes as a range) that

- names no sheet and covers a box on the formula's own sheet, away from the formula's own cell, small enough to check,
  holding only values written as such or blanks no table could spill into, told without calculating anything
  (`choiceRanges.ts` `holdsOnlyValues`, the check #689's catcher chain box passes), and
- holds no error (a number past the doubles counts as one), read before the first argument.

Only then, only where the first argument answers a value by its grammar (`answersValue`, a draw included: one that may
answer a reference, such as `IF(RAND()>=0,A1,A2)`, would lose it when read as a value), and only where it may be read
ahead as for one plain cell (`readsAnewAhead` or `readsValueAhead`, no lift over a table), is the first argument calculated once: where the call
catches its one value the fallback reference is passed; where it does not, the error the range end answers. Every
decision that could refuse is taken before the first argument is calculated, so no read is discarded and a nest still
draws once at each depth. Anything else reads as on main.

## Left out

- A fallback holding a formula, an error, a number past the doubles, the formula's own cell, or on another sheet: as
  on main (the plain-cell first argument also refuses a fallback holding an error; #841).
- A first argument that may answer a reference, drawing or not (`IFERROR(IFERROR(1/0,1/0),A1:A2)`,
  `IFERROR(IF(RAND()>=0,A1,A2),A1:A2)`), or is lifted over a table
  (`RANDARRAY(1)/0`): as on main, as with a one-cell fallback.
- An intersection beside such a range end answers `#ERROR!`, as every catcher range end does (#842).

## Verification

- `tests/engine/test_catcherRangeFallback.ts`: the issue's rows, LET equivalence with one calculation of the first
  argument, the range end's error where not caught, a nest drawing once, and the refused fallbacks reading as main.
- `tests/engine/test_passedReference.ts`: unit cases for the new shape, including the read order (fallback first, the
  first unread where the fallback holds an error) and nothing read where the shape is refused.
- Old-vs-new over generated catchers beside `:` (first arguments alike, drawing, lifted, cells and nests; fallbacks of
  one cell, written ranges, ranges holding formulas or errors or the own cell, other and missing sheets; several
  readers; either side): every changed answer equals the LET form's, draw counts included, except where the LET form
  calculates the first argument more often than the catcher now does.
