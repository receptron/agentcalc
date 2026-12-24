# fix: TREND's new x, an IF or CHOOSE of literals and draws, is decided once (part of #226)

## Problem

`trendHandler` reads new_x as a table (`gridRead`) to tell one value from many; at one value, `trendAtOneX` calculates
the argument again as a value (`singleNewX` → `collectArgumentValues` → `chosenOf`). A choosing call was therefore
decided twice: a draw in its condition was taken twice, and the answer followed the second decision.

## Fix

`decidedNewX` (`regression.ts`) decides new x once with `chosenOf`, before anything else reads it, and TREND reads
what it chose in its place by its existing path: the chosen argument's text (decided again the same way if it is
itself such a choice), or the one value chosen, coerced as a scalar new x is.

What is permitted (`decidesAhead`), from the text alone so that nothing is calculated and then discarded: an `IF` or
`CHOOSE` that `isCellFreeChoice` accepts (literals, operators and the cell-free choosing, logical and drawing calls,
each with an argument count it takes) and that writes no array constant. Deciding it ahead reads no cell, sets no shape
and throws nothing. Everything else is read as before. The review rounds showed why each wider form fails:

- a cell, a picker or a computed range read in its place is not read as through the call (a blank cell is 0 one way
  and `#VALUE!` the other; `A1:INDEX(…)` is resolved by the table read before the choice);
- another operand (an array constant, a lifted LET) shapes the call's spill;
- a catcher's decision is its own first argument's value, read through the call as a table cell;
- deciding ahead and then declining calculates the argument once more.

## Scope

Only TREND's new x, and only the permitted choices. Left in #226: other choices as new x (they still decide twice, as
on main), and TRIMRANGE of a computed array that draws (`TRIMRANGE(IF(RAND()<2,SEQUENCE(3),1))`).

## Verification

- `tests/engine/test_trendChosenNewXOnce.ts`: one draw for each permitted choice and the reading its first draw chose in
  both branch orders, red on main; answers and spills pinned to main's for the forms the rule leaves alone.
- Old and new over generated TREND formulas (IF, CHOOSE, IFS, SWITCH, IFERROR, IFNA and nested choices over literals,
  cells, blanks, pickers, computed ranges, LET bindings, array constants, tables, errors and draws), comparing the whole
  spill and, for formulas with a draw, the answer and the draws taken: no formula without a draw differs, and every
  formula with one that differs takes fewer draws.
