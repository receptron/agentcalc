# fix: TREND's chosen new x is decided once (part of #226)

## Problem

`trendHandler` reads new_x as a table (`gridRead`) to tell one value from many; at one value, `trendAtOneX` calculates
the argument again as a value (`singleNewX` → `collectArgumentValues` → `chosenOf`). A choosing call was therefore
decided twice: a draw in its condition was taken twice, and the value reading followed the second decision, so the
answer could depend on which kind of argument the first draw chose.

## Fix

`decidedNewX` (`regression.ts`) decides a choosing call (`CHOICE_OUTCOMES`) once with `chosenOf`, before anything
else reads new_x, and TREND then reads what it chose in its place by its existing path: the chosen argument's text
(decided again, once, if it is itself a choosing call), or the one value chosen, coerced as a scalar new x is.

Permitted readings (`readsAsChosen`), each one that reads alike in its place and through the call:

- IF, IFS, SWITCH, CHOOSE: the chosen argument, or a chosen value that is not an array.
- IFERROR, IFNA: the fallback argument, or a number the first argument answered. The first argument itself, and any
  other value it answered, is read through the call as before: through the call a one-cell table's text, logical or
  blank is `#VALUE!`, where in its place it would be coerced.

Anything else is read as before, so it may still decide twice.

## Scope

Only TREND's new x. Left in #226: TRIMRANGE of a computed array that draws (`TRIMRANGE(IF(RAND()<2,SEQUENCE(3),1))`
still draws twice), and a catcher whose own first argument answered a non-number.

## Verification

- `tests/engine/test_trendChosenNewXOnce.ts`: one draw for each choosing call and the reading its first draw chose in
  both branch orders, red on main; answers pinned to main's for arguments whose readings differ (blank, referenced and
  formula text, TAKE/DROP/XLOOKUP blanks, array constants, LET bindings, a catcher's first argument).
- Old and new over generated TREND formulas (choices, nested choices and catchers over numbers, text, logicals, blanks,
  references, pickers, array constants, tables, errors and LET bindings; several seeds): no answer differs.
